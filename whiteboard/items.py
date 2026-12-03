"""Elementos del lienzo: figuras con texto, imágenes, conectores y trazos a mano alzada."""
from __future__ import annotations

import uuid

from PySide6.QtCore import QLineF, QPointF, QRectF, QSizeF, Qt
from PySide6.QtGui import (QBrush, QColor, QFont, QPainter, QPainterPath,
                           QPainterPathStroker, QPen, QPolygonF, QTextCursor,
                           QTextOption)
from PySide6.QtWidgets import QGraphicsItem, QGraphicsTextItem

SELECTION_COLOR = QColor("#4262FF")
HANDLE_PX = 9          # tamaño de los tiradores en píxeles de pantalla
MIN_SIZE = 16
TEXT_PAD = 8

SHAPE_KINDS = ("rect", "rounded", "ellipse", "diamond", "triangle", "sticky", "text")

DEFAULT_SIZES = {
    "rect": (180, 110), "rounded": (180, 110), "ellipse": (160, 120),
    "diamond": (160, 140), "triangle": (150, 130), "sticky": (200, 200),
    "text": (240, 40),
}

HANDLE_CURSORS = {
    "tl": Qt.SizeFDiagCursor, "br": Qt.SizeFDiagCursor,
    "tr": Qt.SizeBDiagCursor, "bl": Qt.SizeBDiagCursor,
    "t": Qt.SizeVerCursor, "b": Qt.SizeVerCursor,
    "l": Qt.SizeHorCursor, "r": Qt.SizeHorCursor,
}


def new_uid() -> str:
    return uuid.uuid4().hex[:12]


def cstr(color) -> str:
    return QColor(color).name(QColor.HexArgb)


def r2(v) -> float:
    return round(float(v), 2)


def view_scale(item) -> float:
    sc = item.scene()
    if sc is not None and sc.views():
        return max(sc.views()[0].transform().m11(), 0.01)
    return 1.0


def notify_moved(item):
    sc = item.scene()
    if sc is not None and hasattr(sc, "item_moved"):
        sc.item_moved(item)


def paint_handle(p: QPainter, rect: QRectF):
    pen = QPen(SELECTION_COLOR, 1.5)
    pen.setCosmetic(True)
    p.setPen(pen)
    p.setBrush(QColor("white"))
    p.drawEllipse(rect)


# --------------------------------------------------------------------------
# Base para elementos con tamaño editable
# --------------------------------------------------------------------------
class ResizableItem(QGraphicsItem):
    keep_aspect = False

    def __init__(self, w, h, uid=None):
        super().__init__()
        self.uid = uid or new_uid()
        self.w = float(w)
        self.h = float(h)
        self._resize_handle = None
        self._start_rect = QRectF()
        self._start_scene = QPointF()
        self.setFlags(QGraphicsItem.ItemIsSelectable | QGraphicsItem.ItemIsMovable
                      | QGraphicsItem.ItemSendsGeometryChanges)
        self.setAcceptHoverEvents(True)

    # -- geometría --------------------------------------------------------
    def rect(self) -> QRectF:
        return QRectF(0, 0, self.w, self.h)

    def body_path(self) -> QPainterPath:
        path = QPainterPath()
        path.addRect(self.rect())
        return path

    def extra_margin(self) -> float:
        return 2.0

    def refresh_geometry(self):
        self.prepareGeometryChange()

    def set_geometry(self, r: QRectF):
        self.prepareGeometryChange()
        self.setPos(r.topLeft())
        self.w = max(r.width(), 1.0)
        self.h = max(r.height(), 1.0)
        self.on_resized()
        notify_moved(self)
        self.update()

    def on_resized(self):
        pass

    def handle_size(self) -> float:
        return HANDLE_PX / view_scale(self)

    def show_handles(self) -> bool:
        sc = self.scene()
        return self.isSelected() and sc is not None and len(sc.selectedItems()) == 1

    def handle_points(self):
        w, h = self.w, self.h
        return {"tl": QPointF(0, 0), "t": QPointF(w / 2, 0), "tr": QPointF(w, 0),
                "r": QPointF(w, h / 2), "br": QPointF(w, h), "b": QPointF(w / 2, h),
                "bl": QPointF(0, h), "l": QPointF(0, h / 2)}

    def handle_rect(self, pt: QPointF, grow: float = 0.0) -> QRectF:
        s = self.handle_size() + grow
        return QRectF(pt.x() - s / 2, pt.y() - s / 2, s, s)

    def handle_at(self, pos: QPointF):
        if not self.show_handles():
            return None
        grow = 4 / view_scale(self)
        for name, pt in self.handle_points().items():
            if self.handle_rect(pt, grow).contains(pos):
                return name
        return None

    def boundingRect(self) -> QRectF:
        m = self.extra_margin()
        if self.isSelected():
            m = max(m, self.handle_size() + 4)
        return self.rect().adjusted(-m, -m, m, m)

    def shape(self) -> QPainterPath:
        path = self.body_path()
        if self.show_handles():
            hp = QPainterPath()
            grow = 4 / view_scale(self)
            for pt in self.handle_points().values():
                hp.addRect(self.handle_rect(pt, grow))
            path = path.united(hp)
        return path

    def paint_selection(self, p: QPainter):
        if not self.isSelected():
            return
        pen = QPen(SELECTION_COLOR, 1.5)
        pen.setCosmetic(True)
        p.setPen(pen)
        p.setBrush(Qt.NoBrush)
        p.drawRect(self.rect())
        if self.show_handles():
            for pt in self.handle_points().values():
                paint_handle(p, self.handle_rect(pt))

    # -- eventos ----------------------------------------------------------
    def itemChange(self, change, value):
        if change == QGraphicsItem.ItemSelectedChange:
            self.prepareGeometryChange()
        elif change == QGraphicsItem.ItemPositionHasChanged:
            notify_moved(self)
        return super().itemChange(change, value)

    def _tool_is_select(self) -> bool:
        sc = self.scene()
        return sc is None or getattr(sc, "tool", "select") == "select"

    def hoverMoveEvent(self, e):
        h = self.handle_at(e.pos()) if self._tool_is_select() else None
        if h:
            self.setCursor(HANDLE_CURSORS[h])
        else:
            self.unsetCursor()
        super().hoverMoveEvent(e)

    def hoverLeaveEvent(self, e):
        self.unsetCursor()
        super().hoverLeaveEvent(e)

    def mousePressEvent(self, e):
        if e.button() == Qt.LeftButton:
            h = self.handle_at(e.pos())
            if h:
                self._resize_handle = h
                self._start_rect = QRectF(self.pos(), QSizeF(self.w, self.h))
                self._start_scene = e.scenePos()
                e.accept()
                return
        super().mousePressEvent(e)

    def mouseMoveEvent(self, e):
        if self._resize_handle:
            self._do_resize(e.scenePos(), e.modifiers())
            e.accept()
            return
        super().mouseMoveEvent(e)

    def mouseReleaseEvent(self, e):
        if self._resize_handle:
            self._resize_handle = None
            e.accept()
            if self.scene() is not None:
                self.scene().commit()
            return
        super().mouseReleaseEvent(e)

    def _do_resize(self, scene_pos: QPointF, mods):
        r = self._start_rect
        d = scene_pos - self._start_scene
        h = self._resize_handle
        left, top, right, bottom = r.left(), r.top(), r.right(), r.bottom()
        if "l" in h:
            left += d.x()
        if "r" in h:
            right += d.x()
        if "t" in h:
            top += d.y()
        if "b" in h:
            bottom += d.y()
        if right - left < MIN_SIZE:
            if "l" in h:
                left = right - MIN_SIZE
            else:
                right = left + MIN_SIZE
        if bottom - top < MIN_SIZE:
            if "t" in h:
                top = bottom - MIN_SIZE
            else:
                bottom = top + MIN_SIZE
        keep = self.keep_aspect != bool(mods & Qt.ShiftModifier)
        if keep and len(h) == 2 and r.height() > 0:
            ratio = r.width() / r.height()
            nh = (right - left) / ratio
            if "t" in h:
                top = bottom - nh
            else:
                bottom = top + nh
        self.set_geometry(QRectF(QPointF(left, top), QPointF(right, bottom)))


# --------------------------------------------------------------------------
# Figuras (rectángulo, elipse, rombo, triángulo, nota adhesiva, texto)
# --------------------------------------------------------------------------
class LabelItem(QGraphicsTextItem):
    """Texto editable dentro de una figura."""

    def __init__(self, owner: "ShapeItem"):
        super().__init__(owner)
        self.owner = owner
        self.setAcceptedMouseButtons(Qt.NoButton)

    def focusOutEvent(self, e):
        super().focusOutEvent(e)
        if e.reason() in (Qt.ActiveWindowFocusReason, Qt.PopupFocusReason):
            return
        self.owner.finish_editing()

    def keyPressEvent(self, e):
        if e.key() == Qt.Key_Escape:
            self.clearFocus()
            return
        super().keyPressEvent(e)


class ShapeItem(ResizableItem):
    item_type = "shape"

    def __init__(self, kind="rect", w=160, h=100, uid=None, fill="#FFFFFFFF",
                 stroke="#FF1A1A1A", stroke_width=2, text="", text_color="#FF1A1A1A",
                 font_size=16, bold=False):
        super().__init__(w, h, uid)
        self.kind = kind if kind in SHAPE_KINDS else "rect"
        self.fill = QColor(fill)
        self.stroke = QColor(stroke)
        self.stroke_width = float(stroke_width)
        self.text_color = QColor(text_color)
        self.font_size = int(font_size)
        self.bold = bool(bold)
        self.editing = False
        self._in_layout = False
        self.label = LabelItem(self)
        self.apply_text_style()
        self.label.setPlainText(text)
        self.label.document().contentsChanged.connect(self.layout_label)
        self.layout_label()

    # -- texto ------------------------------------------------------------
    @property
    def text(self) -> str:
        return self.label.toPlainText()

    def apply_text_style(self):
        f = QFont()
        f.setPixelSize(max(self.font_size, 4))
        f.setBold(self.bold)
        self.label.setFont(f)
        self.label.setDefaultTextColor(self.text_color)
        opt = QTextOption(Qt.AlignLeft if self.kind == "text" else Qt.AlignHCenter)
        opt.setWrapMode(QTextOption.WrapAtWordBoundaryOrAnywhere)
        self.label.document().setDefaultTextOption(opt)
        self.layout_label()

    def text_area(self) -> QRectF:
        w, h, k = self.w, self.h, self.kind
        if k == "text":
            return QRectF(0, 0, w, h)
        if k == "ellipse":
            r = QRectF(w * 0.15, h * 0.15, w * 0.7, h * 0.7)
        elif k == "diamond":
            r = QRectF(w * 0.22, h * 0.22, w * 0.56, h * 0.56)
        elif k == "triangle":
            r = QRectF(w * 0.22, h * 0.45, w * 0.56, h * 0.5)
        else:
            r = QRectF(0, 0, w, h)
        pad = min(TEXT_PAD, r.width() / 4, r.height() / 4)
        return r.adjusted(pad, pad, -pad, -pad)

    def layout_label(self):
        if self._in_layout:
            return
        self._in_layout = True
        try:
            ta = self.text_area()
            self.label.setTextWidth(max(ta.width(), 20))
            dh = self.label.document().size().height()
            if self.kind == "text":
                if abs(self.h - dh) > 0.5:
                    self.prepareGeometryChange()
                    self.h = dh
                    notify_moved(self)
                self.label.setPos(0, 0)
            else:
                if self.kind in ("rect", "rounded", "sticky") and dh > ta.height() + 0.5:
                    self.prepareGeometryChange()
                    self.h += dh - ta.height()
                    ta = self.text_area()
                    notify_moved(self)
                self.label.setPos(ta.left(), ta.top() + (ta.height() - dh) / 2)
        finally:
            self._in_layout = False

    def start_editing(self, select_all=False):
        self.editing = True
        self.label.setTextInteractionFlags(Qt.TextEditorInteraction)
        self.label.setAcceptedMouseButtons(Qt.LeftButton)
        self.label.setFocus(Qt.MouseFocusReason)
        c = self.label.textCursor()
        if select_all:
            c.select(QTextCursor.Document)
        else:
            c.movePosition(QTextCursor.End)
        self.label.setTextCursor(c)
        self.update()

    def finish_editing(self):
        if not self.editing:
            return
        self.editing = False
        self.label.setTextInteractionFlags(Qt.NoTextInteraction)
        self.label.setAcceptedMouseButtons(Qt.NoButton)
        c = self.label.textCursor()
        c.clearSelection()
        self.label.setTextCursor(c)
        self.update()
        sc = self.scene()
        if sc is not None and hasattr(sc, "on_edit_finished"):
            sc.on_edit_finished(self)

    # -- estilo -----------------------------------------------------------
    def set_style(self, **kw):
        if "fill" in kw:
            self.fill = QColor(kw["fill"])
        if "stroke" in kw:
            self.stroke = QColor(kw["stroke"])
            if self.stroke.alpha() and self.stroke_width == 0:
                self.stroke_width = 2
        if "stroke_width" in kw:
            self.stroke_width = float(kw["stroke_width"])
        text_changed = False
        if "text_color" in kw:
            self.text_color = QColor(kw["text_color"])
            text_changed = True
        if "font_size" in kw:
            self.font_size = int(kw["font_size"])
            text_changed = True
        if "bold" in kw:
            self.bold = bool(kw["bold"])
            text_changed = True
        if text_changed:
            self.apply_text_style()
        self.prepareGeometryChange()
        self.update()

    # -- dibujo -----------------------------------------------------------
    def body_path(self) -> QPainterPath:
        w, h, k = self.w, self.h, self.kind
        path = QPainterPath()
        if k == "rounded":
            rad = min(16.0, w / 4, h / 4)
            path.addRoundedRect(QRectF(0, 0, w, h), rad, rad)
        elif k == "ellipse":
            path.addEllipse(QRectF(0, 0, w, h))
        elif k == "diamond":
            path.addPolygon(QPolygonF([QPointF(w / 2, 0), QPointF(w, h / 2),
                                       QPointF(w / 2, h), QPointF(0, h / 2)]))
            path.closeSubpath()
        elif k == "triangle":
            path.addPolygon(QPolygonF([QPointF(w / 2, 0), QPointF(w, h), QPointF(0, h)]))
            path.closeSubpath()
        else:
            path.addRect(QRectF(0, 0, w, h))
        return path

    def extra_margin(self) -> float:
        return self.stroke_width / 2 + 6

    def on_resized(self):
        self.layout_label()

    def paint(self, p: QPainter, option, widget=None):
        p.setRenderHint(QPainter.Antialiasing)
        path = self.body_path()
        if self.kind == "sticky":
            p.setPen(Qt.NoPen)
            p.setBrush(QColor(0, 0, 0, 30))
            p.drawPath(path.translated(2, 4))
        p.setBrush(QBrush(self.fill) if self.fill.alpha() else Qt.NoBrush)
        if self.stroke_width > 0 and self.stroke.alpha():
            pen = QPen(self.stroke, self.stroke_width)
            pen.setJoinStyle(Qt.MiterJoin if self.kind in ("rect", "sticky") else Qt.RoundJoin)
            p.setPen(pen)
        else:
            p.setPen(Qt.NoPen)
        p.drawPath(path)
        if self.kind == "text" and self.editing and not self.isSelected():
            pen = QPen(SELECTION_COLOR, 1, Qt.DashLine)
            pen.setCosmetic(True)
            p.setPen(pen)
            p.setBrush(Qt.NoBrush)
            p.drawRect(self.rect())
        self.paint_selection(p)

    def mouseDoubleClickEvent(self, e):
        if e.button() == Qt.LeftButton and not self.handle_at(e.pos()):
            self.start_editing()
            e.accept()
            return
        super().mouseDoubleClickEvent(e)

    # -- serialización ----------------------------------------------------
    def to_dict(self) -> dict:
        return {"type": "shape", "id": self.uid, "kind": self.kind,
                "x": r2(self.x()), "y": r2(self.y()), "w": r2(self.w), "h": r2(self.h),
                "z": self.zValue(), "fill": cstr(self.fill), "stroke": cstr(self.stroke),
                "stroke_width": r2(self.stroke_width), "text": self.text,
                "text_color": cstr(self.text_color), "font_size": self.font_size,
                "bold": self.bold}

    @classmethod
    def from_dict(cls, d: dict, scene=None) -> "ShapeItem":
        it = cls(kind=d.get("kind", "rect"), w=d.get("w", 160), h=d.get("h", 100),
                 uid=d.get("id"), fill=d.get("fill", "#FFFFFFFF"),
                 stroke=d.get("stroke", "#FF1A1A1A"), stroke_width=d.get("stroke_width", 2),
                 text=d.get("text", ""), text_color=d.get("text_color", "#FF1A1A1A"),
                 font_size=d.get("font_size", 16), bold=d.get("bold", False))
        it.setPos(d.get("x", 0), d.get("y", 0))
        it.setZValue(d.get("z", 0))
        return it


# --------------------------------------------------------------------------
# Imágenes
# --------------------------------------------------------------------------
class ImageItem(ResizableItem):
    item_type = "image"
    keep_aspect = True

    def __init__(self, key, pixmap, w, h, uid=None):
        super().__init__(w, h, uid)
        self.key = key
        self.pixmap = pixmap

    def paint(self, p: QPainter, option, widget=None):
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        if self.pixmap is not None and not self.pixmap.isNull():
            p.drawPixmap(self.rect(), self.pixmap, QRectF(self.pixmap.rect()))
        else:
            p.fillRect(self.rect(), QColor("#DDDDDD"))
        self.paint_selection(p)

    def set_style(self, **kw):
        pass

    def to_dict(self) -> dict:
        return {"type": "image", "id": self.uid, "image": self.key,
                "x": r2(self.x()), "y": r2(self.y()), "w": r2(self.w), "h": r2(self.h),
                "z": self.zValue()}

    @classmethod
    def from_dict(cls, d: dict, scene=None) -> "ImageItem":
        pix = scene.get_pixmap(d.get("image")) if scene is not None else None
        it = cls(d.get("image"), pix, d.get("w", 100), d.get("h", 100), uid=d.get("id"))
        it.setPos(d.get("x", 0), d.get("y", 0))
        it.setZValue(d.get("z", 0))
        return it


# --------------------------------------------------------------------------
# Conectores (flechas entre figuras)
# --------------------------------------------------------------------------
def edge_point(item: ResizableItem, inside: QPointF, outside: QPointF) -> QPointF:
    """Punto donde el segmento inside→outside sale del contorno de la figura."""
    body = item.body_path()

    def contains(pt):
        return body.contains(item.mapFromScene(pt))

    if contains(outside):
        return inside
    lo, hi = 0.0, 1.0
    for _ in range(22):
        mid = (lo + hi) / 2
        if contains(inside + (outside - inside) * mid):
            lo = mid
        else:
            hi = mid
    return inside + (outside - inside) * hi


class ConnectorItem(QGraphicsItem):
    item_type = "connector"

    def __init__(self, src=None, dst=None, src_pt=None, dst_pt=None, uid=None,
                 stroke="#FF1A1A1A", stroke_width=2, arrow="end"):
        super().__init__()
        self.uid = uid or new_uid()
        self.src = src
        self.dst = dst
        self.src_pt = QPointF(src_pt) if src_pt is not None else QPointF()
        self.dst_pt = QPointF(dst_pt) if dst_pt is not None else QPointF()
        self.stroke = QColor(stroke)
        self.stroke_width = float(stroke_width)
        self.arrow = arrow  # "none" | "end" | "both"
        self.p1 = QPointF()
        self.p2 = QPointF()
        self._drag_end = None
        self.setFlags(QGraphicsItem.ItemIsSelectable)
        self.setAcceptHoverEvents(True)
        self.update_path()

    @staticmethod
    def _anchor(item, fallback: QPointF) -> QPointF:
        if item is None:
            return QPointF(fallback)
        return item.mapToScene(item.rect().center())

    def update_path(self):
        a = self._anchor(self.src, self.src_pt)
        b = self._anchor(self.dst, self.dst_pt)
        p1 = edge_point(self.src, a, b) if self.src is not None else a
        p2 = edge_point(self.dst, b, a) if self.dst is not None else b
        self.prepareGeometryChange()
        self.p1, self.p2 = p1, p2
        self.update()

    def refresh_geometry(self):
        self.prepareGeometryChange()

    def arrow_size(self) -> float:
        return 9 + self.stroke_width * 2.5

    def boundingRect(self) -> QRectF:
        m = self.arrow_size() + self.stroke_width + 6
        if self.isSelected():
            m += (HANDLE_PX + 4) / view_scale(self)
        return QRectF(self.p1, self.p2).normalized().adjusted(-m, -m, m, m)

    def shape(self) -> QPainterPath:
        path = QPainterPath(self.p1)
        path.lineTo(self.p2)
        st = QPainterPathStroker()
        st.setWidth(max(self.stroke_width + 6, 10 / view_scale(self)))
        st.setCapStyle(Qt.RoundCap)
        out = st.createStroke(path)
        if self.isSelected():
            r = (HANDLE_PX + 4) / view_scale(self)
            for pt in (self.p1, self.p2):
                e = QPainterPath()
                e.addEllipse(pt, r, r)
                out = out.united(e)
        return out

    def _head(self, p: QPainter, tip: QPointF, u: QPointF):
        size = self.arrow_size()
        base = tip - u * size
        n = QPointF(-u.y(), u.x())
        p.drawPolygon(QPolygonF([tip, base + n * size * 0.45, base - n * size * 0.45]))

    def paint(self, p: QPainter, option, widget=None):
        p.setRenderHint(QPainter.Antialiasing)
        a, b = self.p1, self.p2
        length = QLineF(a, b).length()
        if self.isSelected():
            halo = QPen(QColor(66, 98, 255, 70), self.stroke_width + 6, Qt.SolidLine, Qt.RoundCap)
            p.setPen(halo)
            p.drawLine(a, b)
        if length > 0.5:
            u = (b - a) / length
            size = self.arrow_size()
            start, end = QPointF(a), QPointF(b)
            if self.arrow in ("end", "both") and length > size:
                end = b - u * size * 0.8
            if self.arrow == "both" and length > 2 * size:
                start = a + u * size * 0.8
            p.setPen(QPen(self.stroke, self.stroke_width, Qt.SolidLine, Qt.RoundCap, Qt.RoundJoin))
            p.drawLine(start, end)
            p.setPen(QPen(self.stroke, 1, Qt.SolidLine, Qt.RoundCap, Qt.RoundJoin))
            p.setBrush(self.stroke)
            if self.arrow in ("end", "both"):
                self._head(p, b, u)
            if self.arrow == "both":
                self._head(p, a, -u)
        if self.isSelected():
            r = HANDLE_PX / view_scale(self)
            for pt in (a, b):
                paint_handle(p, QRectF(pt.x() - r / 2, pt.y() - r / 2, r, r))

    def set_style(self, **kw):
        if "stroke" in kw:
            c = QColor(kw["stroke"])
            if c.alpha():
                self.stroke = c
        if "stroke_width" in kw:
            self.stroke_width = max(1.0, float(kw["stroke_width"]))
        if "arrow" in kw:
            self.arrow = kw["arrow"]
        self.prepareGeometryChange()
        self.update()

    # -- arrastre de extremos ---------------------------------------------
    def end_at(self, pos: QPointF):
        if not self.isSelected():
            return None
        r = (HANDLE_PX + 4) / view_scale(self)
        if QLineF(pos, self.p2).length() <= r:
            return "dst"
        if QLineF(pos, self.p1).length() <= r:
            return "src"
        return None

    def hoverMoveEvent(self, e):
        if self.end_at(e.pos()):
            self.setCursor(Qt.CrossCursor)
        else:
            self.unsetCursor()
        super().hoverMoveEvent(e)

    def mousePressEvent(self, e):
        if e.button() == Qt.LeftButton:
            end = self.end_at(e.pos())
            if end:
                self._drag_end = end
                e.accept()
                return
        super().mousePressEvent(e)

    def mouseMoveEvent(self, e):
        if self._drag_end:
            if self._drag_end == "src":
                self.src, self.src_pt = None, e.scenePos()
            else:
                self.dst, self.dst_pt = None, e.scenePos()
            self.update_path()
            e.accept()
            return
        super().mouseMoveEvent(e)

    def mouseReleaseEvent(self, e):
        if self._drag_end:
            sc = self.scene()
            target = sc.shape_at(e.scenePos()) if sc is not None else None
            other = self.dst if self._drag_end == "src" else self.src
            if target is not None and target is not other:
                if self._drag_end == "src":
                    self.src = target
                else:
                    self.dst = target
            self._drag_end = None
            self.update_path()
            e.accept()
            if sc is not None:
                sc.commit()
            return
        super().mouseReleaseEvent(e)

    def to_dict(self) -> dict:
        return {"type": "connector", "id": self.uid,
                "src": self.src.uid if self.src is not None else None,
                "dst": self.dst.uid if self.dst is not None else None,
                "src_pt": [r2(self.p1.x()), r2(self.p1.y())],
                "dst_pt": [r2(self.p2.x()), r2(self.p2.y())],
                "z": self.zValue(), "stroke": cstr(self.stroke),
                "stroke_width": r2(self.stroke_width), "arrow": self.arrow}

    @classmethod
    def from_dict(cls, d: dict, src=None, dst=None, offset=QPointF()) -> "ConnectorItem":
        sp = d.get("src_pt", [0, 0])
        dp = d.get("dst_pt", [0, 0])
        it = cls(src=src, dst=dst, src_pt=QPointF(sp[0], sp[1]) + offset,
                 dst_pt=QPointF(dp[0], dp[1]) + offset, uid=d.get("id"),
                 stroke=d.get("stroke", "#FF1A1A1A"), stroke_width=d.get("stroke_width", 2),
                 arrow=d.get("arrow", "end"))
        it.setZValue(d.get("z", 0))
        return it


# --------------------------------------------------------------------------
# Trazos a mano alzada
# --------------------------------------------------------------------------
class PenItem(QGraphicsItem):
    item_type = "pen"

    def __init__(self, points=None, uid=None, stroke="#FF1A1A1A", stroke_width=3):
        super().__init__()
        self.uid = uid or new_uid()
        self.points = [QPointF(p) for p in (points or [])]
        self.stroke = QColor(stroke)
        self.stroke_width = float(stroke_width)
        self._path = QPainterPath()
        self.setFlags(QGraphicsItem.ItemIsSelectable | QGraphicsItem.ItemIsMovable
                      | QGraphicsItem.ItemSendsGeometryChanges)
        self.rebuild()

    def rebuild(self):
        self.prepareGeometryChange()
        pts = self.points
        path = QPainterPath()
        if pts:
            path.moveTo(pts[0])
            if len(pts) == 1:
                path.lineTo(pts[0] + QPointF(0.01, 0))
            elif len(pts) == 2:
                path.lineTo(pts[1])
            else:
                for i in range(1, len(pts) - 1):
                    path.quadTo(pts[i], (pts[i] + pts[i + 1]) / 2)
                path.lineTo(pts[-1])
        self._path = path
        self.update()

    def refresh_geometry(self):
        self.prepareGeometryChange()

    def add_point(self, pt: QPointF):
        if self.points and QLineF(self.points[-1], pt).length() < 1.5 / view_scale(self):
            return
        self.points.append(QPointF(pt))
        self.rebuild()

    def finalize(self):
        if not self.points:
            return
        off = QPolygonF(self.points).boundingRect().topLeft()
        self.points = [p - off for p in self.points]
        self.setPos(self.pos() + off)
        self.rebuild()

    def boundingRect(self) -> QRectF:
        m = self.stroke_width / 2 + 4
        return self._path.boundingRect().adjusted(-m, -m, m, m)

    def shape(self) -> QPainterPath:
        st = QPainterPathStroker()
        st.setWidth(max(self.stroke_width + 6, 10 / view_scale(self)))
        st.setCapStyle(Qt.RoundCap)
        st.setJoinStyle(Qt.RoundJoin)
        return st.createStroke(self._path)

    def paint(self, p: QPainter, option, widget=None):
        p.setRenderHint(QPainter.Antialiasing)
        p.setBrush(Qt.NoBrush)
        p.setPen(QPen(self.stroke, self.stroke_width, Qt.SolidLine, Qt.RoundCap, Qt.RoundJoin))
        p.drawPath(self._path)
        if self.isSelected():
            pen = QPen(SELECTION_COLOR, 1.2, Qt.DashLine)
            pen.setCosmetic(True)
            p.setPen(pen)
            p.drawRect(self._path.boundingRect())

    def itemChange(self, change, value):
        if change == QGraphicsItem.ItemSelectedChange:
            self.prepareGeometryChange()
        return super().itemChange(change, value)

    def set_style(self, **kw):
        if "stroke" in kw:
            c = QColor(kw["stroke"])
            if c.alpha():
                self.stroke = c
        if "stroke_width" in kw:
            self.stroke_width = max(1.0, float(kw["stroke_width"]))
        self.prepareGeometryChange()
        self.update()

    def to_dict(self) -> dict:
        flat = []
        for p in self.points:
            flat += [round(p.x(), 1), round(p.y(), 1)]
        return {"type": "pen", "id": self.uid, "x": r2(self.x()), "y": r2(self.y()),
                "z": self.zValue(), "points": flat, "stroke": cstr(self.stroke),
                "stroke_width": r2(self.stroke_width)}

    @classmethod
    def from_dict(cls, d: dict, scene=None) -> "PenItem":
        flat = d.get("points", [])
        pts = [QPointF(flat[i], flat[i + 1]) for i in range(0, len(flat) - 1, 2)]
        it = cls(pts, uid=d.get("id"), stroke=d.get("stroke", "#FF1A1A1A"),
                 stroke_width=d.get("stroke_width", 3))
        it.setPos(d.get("x", 0), d.get("y", 0))
        it.setZValue(d.get("z", 0))
        return it


BOARD_TYPES = (ShapeItem, ImageItem, ConnectorItem, PenItem)
