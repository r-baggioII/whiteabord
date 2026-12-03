"""Vista del lienzo infinito: cuadrícula de puntos, zoom, paneo y atajos de teclado."""
from __future__ import annotations

import math

from PySide6.QtCore import QEvent, QPointF, Qt, Signal
from PySide6.QtGui import QColor, QPainter, QPen, QPolygonF
from PySide6.QtWidgets import QGraphicsView

from .items import ShapeItem
from .scene import CREATION_TOOLS, BoardScene

BG_COLOR = QColor("#F5F6F8")
DOT_COLOR = QColor("#C8CAD2")
MIN_ZOOM, MAX_ZOOM = 0.1, 6.0

TOOL_KEYS = {
    Qt.Key_V: "select", Qt.Key_H: "hand", Qt.Key_R: "rect", Qt.Key_U: "rounded",
    Qt.Key_O: "ellipse", Qt.Key_D: "diamond", Qt.Key_Y: "triangle", Qt.Key_N: "sticky",
    Qt.Key_T: "text", Qt.Key_L: "connector", Qt.Key_P: "pen",
}


class BoardView(QGraphicsView):
    zoomChanged = Signal(float)

    def __init__(self, scene: BoardScene, parent=None):
        super().__init__(scene, parent)
        self.board = scene
        self.setRenderHints(QPainter.Antialiasing | QPainter.TextAntialiasing
                            | QPainter.SmoothPixmapTransform)
        self.setViewportUpdateMode(QGraphicsView.FullViewportUpdate)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.setVerticalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.setTransformationAnchor(QGraphicsView.AnchorUnderMouse)
        self.setResizeAnchor(QGraphicsView.AnchorViewCenter)
        self.setFrameShape(QGraphicsView.NoFrame)
        self.setAcceptDrops(True)
        self.setContextMenuPolicy(Qt.CustomContextMenu)
        self.viewport().grabGesture(Qt.PinchGesture)
        self._panning = False
        self._pan_last = QPointF()
        self._space = False
        scene.toolChanged.connect(self.on_tool)
        self.on_tool(scene.tool)
        self.centerOn(0, 0)

    # ------------------------------------------------------------------
    def zoom(self) -> float:
        return self.transform().m11()

    def is_editing(self) -> bool:
        return self.board.editing_item() is not None

    def center_scene(self) -> QPointF:
        return self.mapToScene(self.viewport().rect().center())

    def cursor_scene(self):
        """Posición del cursor en la escena si está dentro del lienzo, si no None."""
        p = self.viewport().mapFromGlobal(self.cursor().pos())
        if self.viewport().rect().contains(p):
            return self.mapToScene(p)
        return None

    def on_tool(self, tool: str):
        if tool == "select":
            self.setDragMode(QGraphicsView.RubberBandDrag)
            self.viewport().setCursor(Qt.ArrowCursor)
        elif tool == "hand":
            self.setDragMode(QGraphicsView.ScrollHandDrag)
        else:
            self.setDragMode(QGraphicsView.NoDrag)
            self.viewport().setCursor(Qt.IBeamCursor if tool == "text" else Qt.CrossCursor)

    def _restore_cursor(self):
        self.on_tool(self.board.tool)

    # ------------------------------------------------------------------
    # Zoom
    # ------------------------------------------------------------------
    def zoom_by(self, factor: float, under_mouse=True):
        cur = self.zoom()
        new = min(MAX_ZOOM, max(MIN_ZOOM, cur * factor))
        if abs(new - cur) < 1e-6:
            return
        self.setTransformationAnchor(QGraphicsView.AnchorUnderMouse if under_mouse
                                     else QGraphicsView.AnchorViewCenter)
        self.scale(new / cur, new / cur)
        self.setTransformationAnchor(QGraphicsView.AnchorUnderMouse)
        self._after_zoom()

    def set_zoom(self, z: float):
        self.zoom_by(z / self.zoom(), under_mouse=False)

    def fit_content(self):
        r = self.board.itemsBoundingRect()
        if r.isEmpty():
            self.set_zoom(1.0)
            self.centerOn(0, 0)
            return
        self.fitInView(r.adjusted(-80, -80, 80, 80), Qt.KeepAspectRatio)
        if self.zoom() > 1.5:
            self.set_zoom(1.5)
        elif self.zoom() < MIN_ZOOM:
            self.set_zoom(MIN_ZOOM)
        self.centerOn(r.center())
        self._after_zoom()

    def _after_zoom(self):
        for it in self.board.selectedItems():
            if hasattr(it, "refresh_geometry"):
                it.refresh_geometry()
        self.zoomChanged.emit(self.zoom())

    def wheelEvent(self, e):
        if e.modifiers() & Qt.ControlModifier:
            delta = e.angleDelta().y() or e.pixelDelta().y()
            self.zoom_by(math.pow(1.0015, delta))
            e.accept()
            return
        pd, ad = e.pixelDelta(), e.angleDelta()
        if not pd.isNull():
            dx, dy = pd.x(), pd.y()
        else:
            dx, dy = ad.x() / 2, ad.y() / 2
        if e.modifiers() & Qt.ShiftModifier and dx == 0:
            dx, dy = dy, 0
        self.horizontalScrollBar().setValue(self.horizontalScrollBar().value() - int(dx))
        self.verticalScrollBar().setValue(self.verticalScrollBar().value() - int(dy))
        e.accept()

    def viewportEvent(self, e):
        if e.type() == QEvent.Gesture:
            pinch = e.gesture(Qt.PinchGesture)
            if pinch is not None:
                self.zoom_by(pinch.scaleFactor())
                return True
        if e.type() == QEvent.NativeGesture and e.gestureType() == Qt.ZoomNativeGesture:
            self.zoom_by(1 + e.value())
            return True
        return super().viewportEvent(e)

    # ------------------------------------------------------------------
    # Paneo: botón central, barra espaciadora + arrastre, o herramienta mano
    # ------------------------------------------------------------------
    def mousePressEvent(self, e):
        if e.button() == Qt.MiddleButton or (e.button() == Qt.LeftButton and self._space):
            self._panning = True
            self._pan_last = e.position()
            self.viewport().setCursor(Qt.ClosedHandCursor)
            e.accept()
            return
        super().mousePressEvent(e)

    def mouseMoveEvent(self, e):
        if self._panning:
            d = e.position() - self._pan_last
            self._pan_last = e.position()
            self.horizontalScrollBar().setValue(self.horizontalScrollBar().value() - int(d.x()))
            self.verticalScrollBar().setValue(self.verticalScrollBar().value() - int(d.y()))
            e.accept()
            return
        super().mouseMoveEvent(e)

    def mouseReleaseEvent(self, e):
        if self._panning and e.button() in (Qt.MiddleButton, Qt.LeftButton):
            self._panning = False
            if self._space:
                self.viewport().setCursor(Qt.OpenHandCursor)
            else:
                self._restore_cursor()
            e.accept()
            return
        super().mouseReleaseEvent(e)

    # ------------------------------------------------------------------
    # Teclado
    # ------------------------------------------------------------------
    def keyPressEvent(self, e):
        if self.is_editing():
            super().keyPressEvent(e)
            return
        key, mods = e.key(), e.modifiers()
        plain = not (mods & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier))
        if key == Qt.Key_Space and plain:
            if not e.isAutoRepeat():
                self._space = True
                self.viewport().setCursor(Qt.OpenHandCursor)
            e.accept()
            return
        if plain and key in TOOL_KEYS:
            self.board.set_tool(TOOL_KEYS[key])
            e.accept()
            return
        if key in (Qt.Key_Delete, Qt.Key_Backspace):
            self.board.delete_selected()
            e.accept()
            return
        if key in (Qt.Key_Return, Qt.Key_Enter, Qt.Key_F2):
            sel = self.board.selected_board_items()
            if len(sel) == 1 and isinstance(sel[0], ShapeItem):
                sel[0].start_editing(select_all=True)
                e.accept()
                return
        if key == Qt.Key_Escape:
            self.board.clearSelection()
            self.board.set_tool("select")
            e.accept()
            return
        arrows = {Qt.Key_Left: (-1, 0), Qt.Key_Right: (1, 0), Qt.Key_Up: (0, -1),
                  Qt.Key_Down: (0, 1)}
        if key in arrows:
            sel = self.board.selected_board_items()
            if sel:
                step = 10 if mods & Qt.ShiftModifier else 1
                dx, dy = arrows[key]
                self.board.translate_items(sel, QPointF(dx * step, dy * step))
                self.board.commit()
                e.accept()
                return
        super().keyPressEvent(e)

    def keyReleaseEvent(self, e):
        if e.key() == Qt.Key_Space and not e.isAutoRepeat() and self._space:
            self._space = False
            if not self._panning:
                self._restore_cursor()
            e.accept()
            return
        super().keyReleaseEvent(e)

    def focusOutEvent(self, e):
        self._space = False
        super().focusOutEvent(e)

    # ------------------------------------------------------------------
    # Fondo con cuadrícula de puntos
    # ------------------------------------------------------------------
    def drawBackground(self, p: QPainter, rect):
        p.fillRect(rect, BG_COLOR)
        z = self.zoom()
        step = 25.0
        while step * z < 18:
            step *= 2
        left = math.floor(rect.left() / step) * step
        top = math.floor(rect.top() / step) * step
        nx = int((rect.right() - left) / step) + 1
        ny = int((rect.bottom() - top) / step) + 1
        if nx * ny > 40000:
            return
        pts = QPolygonF([QPointF(left + i * step, top + j * step)
                         for i in range(nx) for j in range(ny)])
        pen = QPen(DOT_COLOR, 2.2 if step * z > 30 else 1.6)
        pen.setCosmetic(True)
        pen.setCapStyle(Qt.RoundCap)
        p.setPen(pen)
        p.drawPoints(pts)

    # ------------------------------------------------------------------
    # Arrastrar y soltar imágenes
    # ------------------------------------------------------------------
    def dragEnterEvent(self, e):
        md = e.mimeData()
        if md.hasUrls() or md.hasImage():
            e.acceptProposedAction()
        else:
            super().dragEnterEvent(e)

    def dragMoveEvent(self, e):
        md = e.mimeData()
        if md.hasUrls() or md.hasImage():
            e.acceptProposedAction()
        else:
            super().dragMoveEvent(e)

    def dropEvent(self, e):
        md = e.mimeData()
        pos = self.mapToScene(e.position().toPoint())
        added = False
        if md.hasUrls():
            for i, url in enumerate(md.urls()):
                if url.isLocalFile():
                    added |= self.window().insert_image_file(url.toLocalFile(),
                                                              pos + QPointF(30 * i, 30 * i))
        if not added and md.hasImage():
            key = self.board.store_qimage(md.imageData())
            added = self.board.add_image(key, pos) is not None
        if added:
            e.acceptProposedAction()
        else:
            e.ignore()


__all__ = ["BoardView", "CREATION_TOOLS"]
