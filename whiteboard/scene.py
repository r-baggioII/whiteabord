"""Escena del tablero: herramientas, creación de elementos, historial y serialización."""
from __future__ import annotations

import base64
import hashlib
import json

from PySide6.QtCore import QBuffer, QIODevice, QPointF, QRectF, Qt, QTimer, Signal
from PySide6.QtGui import QColor, QImage, QPainter, QPixmap
from PySide6.QtWidgets import QGraphicsScene
from shiboken6 import isValid

from .items import (BOARD_TYPES, DEFAULT_SIZES, ConnectorItem, ImageItem,
                    LabelItem, PenItem, ShapeItem, new_uid)

SHAPE_TOOLS = ("rect", "rounded", "ellipse", "diamond", "triangle", "sticky")
CREATION_TOOLS = SHAPE_TOOLS + ("text", "connector", "pen")
MAX_HISTORY = 300
FILE_VERSION = 1


class BoardScene(QGraphicsScene):
    toolChanged = Signal(str)
    historyChanged = Signal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setSceneRect(-50000, -50000, 100000, 100000)
        self.setItemIndexMethod(QGraphicsScene.NoIndex)
        self.tool = "select"
        self.defaults = {
            "fill": "#FFFFFFFF", "stroke": "#FF1A1A1A", "stroke_width": 2,
            "text_color": "#FF1A1A1A", "font_size": 16, "bold": False,
            "sticky_fill": "#FFFFF59D", "arrow": "end",
        }
        self.assets: dict[str, str] = {}
        self._pix_cache: dict[str, QPixmap] = {}
        self._z = 0.0
        self._loading = False
        self._creating = None
        self._create_start = QPointF()
        self.history: list[str] = []
        self.hindex = 0
        self.saved_index = 0
        self.reset_history()

    # ------------------------------------------------------------------
    # Consultas
    # ------------------------------------------------------------------
    def board_items(self):
        return [i for i in self.items() if isinstance(i, BOARD_TYPES)]

    def selected_board_items(self):
        return [i for i in self.selectedItems() if isinstance(i, BOARD_TYPES)]

    def connectors(self):
        return [i for i in self.items() if isinstance(i, ConnectorItem)]

    def shape_at(self, pos: QPointF, exclude=None):
        for it in self.items(pos):
            if isinstance(it, LabelItem):
                it = it.owner
            if isinstance(it, (ShapeItem, ImageItem)) and it is not exclude:
                return it
        return None

    def editing_item(self):
        fi = self.focusItem()
        if isinstance(fi, LabelItem) and fi.owner.editing:
            return fi.owner
        return None

    def next_z(self) -> float:
        self._z += 1
        return self._z

    def set_tool(self, tool: str):
        if tool == self.tool:
            return
        self.tool = tool
        if tool != "select":
            self.setFocusItem(None)
        self.toolChanged.emit(tool)

    # ------------------------------------------------------------------
    # Creación de elementos
    # ------------------------------------------------------------------
    def make_shape(self, kind: str, rect: QRectF) -> ShapeItem:
        d = self.defaults
        if kind == "sticky":
            fill, stroke, sw = d["sticky_fill"], "#00000000", 0
        elif kind == "text":
            fill, stroke, sw = "#00000000", "#00000000", 0
        else:
            fill, stroke, sw = d["fill"], d["stroke"], d["stroke_width"]
        it = ShapeItem(kind, rect.width(), rect.height(), fill=fill, stroke=stroke,
                       stroke_width=sw, text_color=d["text_color"],
                       font_size=d["font_size"], bold=d["bold"])
        it.setPos(rect.topLeft())
        self.addItem(it)
        it.setZValue(self.next_z())
        return it

    def add_text(self, pos: QPointF, text: str = "", edit=True) -> ShapeItem:
        w, h = DEFAULT_SIZES["text"]
        it = self.make_shape("text", QRectF(pos.x(), pos.y() - h / 2, w, h))
        it.label.setPlainText(text)
        self.clearSelection()
        it.setSelected(True)
        if edit:
            it.start_editing()
        return it

    def store_image_bytes(self, data: bytes) -> str:
        b64 = base64.b64encode(data).decode("ascii")
        key = hashlib.sha1(data).hexdigest()[:16]
        self.assets.setdefault(key, b64)
        return key

    def store_qimage(self, img: QImage) -> str:
        buf = QBuffer()
        buf.open(QIODevice.WriteOnly)
        img.save(buf, "PNG")
        return self.store_image_bytes(bytes(buf.data()))

    def get_pixmap(self, key):
        if key not in self._pix_cache:
            pix = QPixmap()
            if key in self.assets:
                pix.loadFromData(base64.b64decode(self.assets[key]))
            self._pix_cache[key] = pix
        return self._pix_cache[key]

    def add_image(self, key: str, center: QPointF) -> ImageItem | None:
        pix = self.get_pixmap(key)
        if pix.isNull():
            return None
        w, h = pix.width(), pix.height()
        s = min(1.0, 600.0 / max(w, h, 1))
        it = ImageItem(key, pix, w * s, h * s)
        it.setPos(center - QPointF(w * s / 2, h * s / 2))
        self.addItem(it)
        it.setZValue(self.next_z())
        self.clearSelection()
        it.setSelected(True)
        self.commit()
        return it

    # ------------------------------------------------------------------
    # Ratón: dibujo con las herramientas
    # ------------------------------------------------------------------
    def mousePressEvent(self, e):
        if e.button() != Qt.LeftButton or self.tool not in CREATION_TOOLS:
            super().mousePressEvent(e)
            return
        self.setFocusItem(None)
        self.clearSelection()
        pos = e.scenePos()
        t = self.tool
        self._create_start = pos
        if t in SHAPE_TOOLS:
            self._creating = self.make_shape(t, QRectF(pos.x(), pos.y(), 1, 1))
        elif t == "text":
            self.add_text(pos)
            self.set_tool("select")
        elif t == "connector":
            src = self.shape_at(pos)
            c = ConnectorItem(src=src, src_pt=pos, dst_pt=pos, stroke=self.defaults["stroke"],
                              stroke_width=max(1, self.defaults["stroke_width"]),
                              arrow=self.defaults["arrow"])
            self.addItem(c)
            c.setZValue(self.next_z())
            self._creating = c
        elif t == "pen":
            pen = PenItem(stroke=self.defaults["stroke"],
                          stroke_width=max(1, self.defaults["stroke_width"]) + 1)
            self.addItem(pen)
            pen.setZValue(self.next_z())
            pen.add_point(pos)
            self._creating = pen
        e.accept()

    def mouseMoveEvent(self, e):
        c = self._creating
        if c is None:
            super().mouseMoveEvent(e)
            return
        pos = e.scenePos()
        if isinstance(c, ShapeItem):
            r = QRectF(self._create_start, pos).normalized()
            if e.modifiers() & Qt.ShiftModifier:
                side = max(r.width(), r.height())
                r = QRectF(self._create_start, self._create_start + QPointF(
                    side if pos.x() >= self._create_start.x() else -side,
                    side if pos.y() >= self._create_start.y() else -side)).normalized()
            c.set_geometry(r)
        elif isinstance(c, ConnectorItem):
            c.dst, c.dst_pt = None, pos
            c.update_path()
        elif isinstance(c, PenItem):
            c.add_point(pos)
        e.accept()

    def mouseReleaseEvent(self, e):
        c = self._creating
        if c is None:
            super().mouseReleaseEvent(e)
            self.commit()
            return
        self._creating = None
        pos = e.scenePos()
        if isinstance(c, ShapeItem):
            dragged = pos - self._create_start
            if abs(dragged.x()) < 8 or abs(dragged.y()) < 8:
                w, h = DEFAULT_SIZES[c.kind]
                s = self._create_start
                c.set_geometry(QRectF(s.x() - w / 2, s.y() - h / 2, w, h))
            c.setSelected(True)
            self.set_tool("select")
            if c.kind == "sticky":
                c.start_editing()
        elif isinstance(c, ConnectorItem):
            target = self.shape_at(pos, exclude=c)
            if target is not None and target is not c.src:
                c.dst = target
            c.update_path()
            if c.dst is None and (c.p2 - c.p1).manhattanLength() < 8:
                self.removeItem(c)
                return
            c.setSelected(True)
            self.set_tool("select")
        elif isinstance(c, PenItem):
            c.finalize()
        self.commit()
        e.accept()

    # ------------------------------------------------------------------
    # Notificaciones de los elementos
    # ------------------------------------------------------------------
    def item_moved(self, item):
        if self._loading:
            return
        for c in self.connectors():
            if c.src is item or c.dst is item:
                c.update_path()

    def on_edit_finished(self, item: ShapeItem):
        if self._loading:
            return
        if item.kind == "text" and not item.text.strip():
            def remove():
                if isValid(item) and item.scene() is self:
                    self.delete_items([item])
            QTimer.singleShot(0, remove)
            return
        self.commit()

    # ------------------------------------------------------------------
    # Edición
    # ------------------------------------------------------------------
    def delete_items(self, items):
        doomed = list(items)
        ids = {id(i) for i in doomed}
        for c in self.connectors():
            if id(c) not in ids and (id(c.src) in ids or id(c.dst) in ids):
                doomed.append(c)
                ids.add(id(c))
        for it in doomed:
            if isinstance(it, ShapeItem) and it.editing:
                it.editing = False
            self.removeItem(it)
        self.commit()

    def delete_selected(self):
        items = self.selected_board_items()
        if items:
            self.delete_items(items)

    def select_all(self):
        for it in self.board_items():
            it.setSelected(True)

    def bring_to_front(self, items):
        for it in sorted(items, key=lambda i: i.zValue()):
            it.setZValue(self.next_z())
        self.commit()

    def send_to_back(self, items):
        zs = [i.zValue() for i in self.board_items()]
        low = min(zs) if zs else 0
        for it in sorted(items, key=lambda i: i.zValue(), reverse=True):
            low -= 1
            it.setZValue(low)
        self.commit()

    def translate_items(self, items, delta: QPointF):
        for it in items:
            if isinstance(it, ConnectorItem):
                it.src_pt += delta
                it.dst_pt += delta
            else:
                it.moveBy(delta.x(), delta.y())
        for it in items:
            if isinstance(it, ConnectorItem):
                it.update_path()

    def paste_data(self, data: dict, offset: QPointF):
        created = self.deserialize(data, offset=offset, new_ids=True)
        self.clearSelection()
        for it in created:
            it.setSelected(True)
        self.commit()
        return created

    # ------------------------------------------------------------------
    # Serialización
    # ------------------------------------------------------------------
    def serialize(self, items=None, with_assets=False) -> dict:
        if items is None:
            items = self.board_items()
        items = sorted(items, key=lambda i: i.zValue())
        data = {"version": FILE_VERSION, "items": [it.to_dict() for it in items]}
        if with_assets:
            keys = {d["image"] for d in data["items"] if d["type"] == "image"}
            data["assets"] = {k: self.assets[k] for k in keys if k in self.assets}
        return data

    def deserialize(self, data: dict, offset=QPointF(), new_ids=False):
        self.assets.update(data.get("assets", {}))
        dicts = sorted(data.get("items", []), key=lambda d: d.get("z", 0))
        idmap = {}
        created = []
        for d in dicts:
            t = d.get("type")
            if t == "shape":
                it = ShapeItem.from_dict(d)
            elif t == "image":
                it = ImageItem.from_dict(d, self)
            elif t == "pen":
                it = PenItem.from_dict(d)
            else:
                continue
            idmap[d.get("id")] = it
            if new_ids:
                it.uid = new_uid()
            it.moveBy(offset.x(), offset.y())
            self.addItem(it)
            created.append(it)
        for d in dicts:
            if d.get("type") != "connector":
                continue
            c = ConnectorItem.from_dict(d, idmap.get(d.get("src")), idmap.get(d.get("dst")),
                                        offset)
            if new_ids:
                c.uid = new_uid()
            self.addItem(c)
            created.append(c)
        if new_ids:
            for it in sorted(created, key=lambda i: i.zValue()):
                it.setZValue(self.next_z())
        else:
            for it in created:
                self._z = max(self._z, it.zValue())
        for it in created:
            if isinstance(it, ConnectorItem):
                it.update_path()
        return created

    def load(self, data: dict):
        self._loading = True
        try:
            self._creating = None
            self.setFocusItem(None)
            self.clear()
            self._z = 0
            self.deserialize(data)
        finally:
            self._loading = False
        for c in self.connectors():
            c.update_path()

    # ------------------------------------------------------------------
    # Historial (deshacer / rehacer) basado en instantáneas
    # ------------------------------------------------------------------
    def snapshot(self) -> str:
        return json.dumps(self.serialize(), sort_keys=True)

    def reset_history(self):
        self.history = [self.snapshot()]
        self.hindex = 0
        self.saved_index = 0
        self.historyChanged.emit()

    def commit(self):
        # Mientras se edita un texto no se guardan instantáneas: se guarda al terminar.
        if self._loading or self._creating is not None or self.editing_item() is not None:
            return
        s = self.snapshot()
        if s == self.history[self.hindex]:
            return
        del self.history[self.hindex + 1:]
        self.history.append(s)
        self.hindex += 1
        if len(self.history) > MAX_HISTORY:
            self.history.pop(0)
            self.hindex -= 1
            self.saved_index -= 1
        self.historyChanged.emit()

    def can_undo(self) -> bool:
        return self.hindex > 0

    def can_redo(self) -> bool:
        return self.hindex < len(self.history) - 1

    def undo(self):
        self.setFocusItem(None)
        self.commit()
        if self.can_undo():
            self.hindex -= 1
            self.load(json.loads(self.history[self.hindex]))
            self.historyChanged.emit()

    def redo(self):
        self.setFocusItem(None)
        self.commit()
        if self.can_redo():
            self.hindex += 1
            self.load(json.loads(self.history[self.hindex]))
            self.historyChanged.emit()

    def mark_saved(self):
        self.saved_index = self.hindex
        self.historyChanged.emit()

    def is_modified(self) -> bool:
        return self.hindex != self.saved_index

    # ------------------------------------------------------------------
    # Exportar
    # ------------------------------------------------------------------
    def export_png(self, path: str, scale: float = 2.0) -> bool:
        self.setFocusItem(None)
        self.clearSelection()
        r = self.itemsBoundingRect()
        if r.isEmpty():
            return False
        r = r.adjusted(-40, -40, 40, 40)
        scale = min(scale, 12000 / max(r.width(), r.height()))
        img = QImage(max(1, int(r.width() * scale)), max(1, int(r.height() * scale)),
                     QImage.Format_ARGB32)
        img.fill(QColor("white"))
        p = QPainter(img)
        p.setRenderHints(QPainter.Antialiasing | QPainter.TextAntialiasing
                         | QPainter.SmoothPixmapTransform)
        self.render(p, QRectF(img.rect()), r)
        p.end()
        return img.save(path)
