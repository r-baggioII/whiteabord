"""Íconos dibujados por código y selector de color."""
from __future__ import annotations

from PySide6.QtCore import QPointF, QRectF, QSize, Qt, Signal
from PySide6.QtGui import (QColor, QFont, QIcon, QPainter, QPainterPath, QPen,
                           QPixmap, QPolygonF)
from PySide6.QtWidgets import (QColorDialog, QGridLayout, QMenu, QToolButton,
                               QWidget, QWidgetAction)

INK = QColor("#2B2D42")
ACCENT = QColor("#4262FF")

PALETTE = [
    "#FFFFFFFF", "#FFFFF59D", "#FFFFCC80", "#FFFFAB91", "#FFF48FB1", "#FFCE93D8",
    "#FF90CAF9", "#FF80DEEA", "#FFA5D6A7", "#FFE6EE9C", "#FFE0E0E0", "#FF9E9E9E",
    "#FF1A1A1A", "#FFE53935", "#FFFB8C00", "#FF43A047", "#FF1E88E5", "#FF8E24AA",
    "#00000000",
]


def _canvas(size=64):
    pm = QPixmap(size, size)
    pm.fill(Qt.transparent)
    p = QPainter(pm)
    p.setRenderHint(QPainter.Antialiasing)
    return pm, p


def _arrow_head(p, tip: QPointF, direction: QPointF, size=12):
    length = (direction.x() ** 2 + direction.y() ** 2) ** 0.5 or 1
    u = direction / length
    n = QPointF(-u.y(), u.x())
    base = tip - u * size
    p.drawPolygon(QPolygonF([tip, base + n * size * 0.55, base - n * size * 0.55]))


def tool_icon(name: str) -> QIcon:
    pm, p = _canvas()
    pen = QPen(INK, 4.5, Qt.SolidLine, Qt.RoundCap, Qt.RoundJoin)
    p.setPen(pen)
    p.setBrush(Qt.NoBrush)
    if name == "select":
        p.setBrush(INK)
        p.setPen(QPen(INK, 2, Qt.SolidLine, Qt.RoundCap, Qt.RoundJoin))
        p.drawPolygon(QPolygonF([QPointF(20, 9), QPointF(20, 50), QPointF(30, 40),
                                 QPointF(37, 55), QPointF(44, 52), QPointF(37, 37),
                                 QPointF(51, 37)]))
    elif name == "hand":
        p.drawLine(QPointF(32, 10), QPointF(32, 54))
        p.drawLine(QPointF(10, 32), QPointF(54, 32))
        p.setBrush(INK)
        p.setPen(QPen(INK, 1))
        for tip, d in ((QPointF(32, 6), QPointF(0, -1)), (QPointF(32, 58), QPointF(0, 1)),
                       (QPointF(6, 32), QPointF(-1, 0)), (QPointF(58, 32), QPointF(1, 0))):
            _arrow_head(p, tip, d, 11)
    elif name == "rect":
        p.drawRect(QRectF(11, 17, 42, 30))
    elif name == "rounded":
        p.drawRoundedRect(QRectF(11, 17, 42, 30), 9, 9)
    elif name == "ellipse":
        p.drawEllipse(QRectF(9, 16, 46, 32))
    elif name == "diamond":
        p.drawPolygon(QPolygonF([QPointF(32, 9), QPointF(55, 32), QPointF(32, 55),
                                 QPointF(9, 32)]))
    elif name == "triangle":
        p.drawPolygon(QPolygonF([QPointF(32, 11), QPointF(55, 51), QPointF(9, 51)]))
    elif name == "sticky":
        path = QPainterPath()
        path.moveTo(11, 11)
        path.lineTo(53, 11)
        path.lineTo(53, 40)
        path.lineTo(40, 53)
        path.lineTo(11, 53)
        path.closeSubpath()
        p.setBrush(QColor("#FFE066"))
        p.setPen(QPen(QColor("#C9A800"), 3, Qt.SolidLine, Qt.RoundCap, Qt.RoundJoin))
        p.drawPath(path)
        p.drawLine(QPointF(53, 40), QPointF(40, 40))
        p.drawLine(QPointF(40, 40), QPointF(40, 53))
    elif name == "text":
        f = QFont()
        f.setPixelSize(46)
        f.setBold(True)
        p.setFont(f)
        p.drawText(QRectF(0, 0, 64, 64), Qt.AlignCenter, "T")
    elif name == "connector":
        p.drawLine(QPointF(12, 52), QPointF(46, 18))
        p.setBrush(INK)
        p.setPen(QPen(INK, 1))
        _arrow_head(p, QPointF(53, 11), QPointF(1, -1), 16)
    elif name == "pen":
        path = QPainterPath(QPointF(9, 44))
        path.cubicTo(QPointF(18, 8), QPointF(30, 62), QPointF(40, 26))
        path.cubicTo(QPointF(45, 12), QPointF(52, 20), QPointF(55, 30))
        p.drawPath(path)
    elif name == "image":
        p.drawRoundedRect(QRectF(9, 13, 46, 38), 5, 5)
        p.setBrush(INK)
        p.setPen(Qt.NoPen)
        p.drawPolygon(QPolygonF([QPointF(13, 47), QPointF(27, 29), QPointF(36, 40),
                                 QPointF(42, 33), QPointF(51, 47)]))
        p.drawEllipse(QRectF(39, 18, 8, 8))
    elif name in ("undo", "redo"):
        if name == "redo":
            p.translate(64, 0)
            p.scale(-1, 1)
        path = QPainterPath(QPointF(50, 50))
        path.cubicTo(QPointF(54, 26), QPointF(36, 18), QPointF(16, 26))
        p.drawPath(path)
        p.setBrush(INK)
        p.setPen(QPen(INK, 1))
        _arrow_head(p, QPointF(10, 28), QPointF(-1, 0.15), 15)
    elif name in ("front", "back"):
        back_r, front_r = QRectF(10, 10, 30, 30), QRectF(24, 24, 30, 30)
        if name == "back":
            p.setBrush(QColor("#9FB0FF"))
            p.drawRect(back_r)
            p.setBrush(QColor("white"))
            p.drawRect(front_r)
        else:
            p.setBrush(QColor("white"))
            p.drawRect(back_r)
            p.setBrush(QColor("#9FB0FF"))
            p.drawRect(front_r)
    elif name == "duplicate":
        p.drawRoundedRect(QRectF(10, 10, 30, 30), 4, 4)
        p.setBrush(QColor("white"))
        p.drawRoundedRect(QRectF(24, 24, 30, 30), 4, 4)
    elif name == "delete":
        p.drawLine(QPointF(12, 18), QPointF(52, 18))
        p.drawLine(QPointF(26, 18), QPointF(28, 10))
        p.drawLine(QPointF(28, 10), QPointF(36, 10))
        p.drawLine(QPointF(36, 10), QPointF(38, 18))
        p.drawPolyline(QPolygonF([QPointF(17, 18), QPointF(20, 54), QPointF(44, 54),
                                  QPointF(47, 18)]))
        p.drawLine(QPointF(28, 28), QPointF(28, 44))
        p.drawLine(QPointF(36, 28), QPointF(36, 44))
    elif name == "fit":
        for (x, y, dx, dy) in ((10, 10, 1, 1), (54, 10, -1, 1), (10, 54, 1, -1), (54, 54, -1, -1)):
            p.drawLine(QPointF(x, y), QPointF(x + 12 * dx, y))
            p.drawLine(QPointF(x, y), QPointF(x, y + 12 * dy))
        p.drawRect(QRectF(23, 23, 18, 18))
    p.end()
    return QIcon(pm)


def app_icon() -> QIcon:
    pm, p = _canvas(256)
    p.setPen(Qt.NoPen)
    p.setBrush(QColor("#4262FF"))
    p.drawRoundedRect(QRectF(8, 8, 240, 240), 48, 48)
    p.setBrush(QColor("#FFE066"))
    p.drawRect(QRectF(44, 50, 84, 84))
    p.setBrush(QColor("white"))
    p.drawEllipse(QRectF(140, 120, 76, 76))
    pen = QPen(QColor("white"), 12, Qt.SolidLine, Qt.RoundCap, Qt.RoundJoin)
    p.setPen(pen)
    p.drawLine(QPointF(118, 146), QPointF(146, 156))
    p.setPen(QPen(QColor("white"), 10, Qt.SolidLine, Qt.RoundCap, Qt.RoundJoin))
    p.setBrush(Qt.NoBrush)
    p.drawRect(QRectF(150, 50, 64, 46))
    p.drawLine(QPointF(48, 200), QPointF(110, 200))
    p.end()
    return QIcon(pm)


def swatch_icon(color: QColor, mode: str = "fill") -> QIcon:
    pm, p = _canvas()
    color = QColor(color)
    transparent = color.alpha() == 0
    if mode == "text":
        f = QFont()
        f.setPixelSize(40)
        f.setBold(True)
        p.setFont(f)
        p.setPen(INK)
        p.drawText(QRectF(0, -6, 64, 56), Qt.AlignCenter, "A")
        p.setPen(QPen(QColor("#888888"), 1.5))
        p.setBrush(color if not transparent else QColor("white"))
        p.drawRoundedRect(QRectF(10, 50, 44, 9), 3, 3)
    elif mode == "stroke":
        if transparent:
            p.setPen(QPen(QColor("#999999"), 3, Qt.DashLine))
        else:
            p.setPen(QPen(color, 9))
        p.setBrush(Qt.NoBrush)
        p.drawRoundedRect(QRectF(14, 14, 36, 36), 6, 6)
        p.setPen(QPen(QColor("#888888"), 1.2))
        p.drawRoundedRect(QRectF(9, 9, 46, 46), 8, 8)
    else:
        r = QRectF(8, 8, 48, 48)
        p.setPen(QPen(QColor("#9A9A9A"), 2))
        p.setBrush(QColor("white") if transparent else color)
        p.drawRoundedRect(r, 9, 9)
        if transparent:
            p.setPen(QPen(QColor("#E53935"), 4, Qt.SolidLine, Qt.RoundCap))
            p.drawLine(QPointF(15, 49), QPointF(49, 15))
    p.end()
    return QIcon(pm)


class ColorButton(QToolButton):
    """Botón que muestra el color actual y despliega una paleta."""
    colorPicked = Signal(QColor)

    def __init__(self, mode: str, tooltip: str, parent=None):
        super().__init__(parent)
        self.mode = mode
        self._color = QColor("black")
        self.setToolTip(tooltip)
        self.setPopupMode(QToolButton.InstantPopup)
        self.setIconSize(QSize(22, 22))
        self.setFocusPolicy(Qt.NoFocus)
        menu = QMenu(self)
        box = QWidget()
        grid = QGridLayout(box)
        grid.setSpacing(4)
        grid.setContentsMargins(8, 8, 8, 8)
        for i, c in enumerate(PALETTE):
            b = QToolButton()
            b.setFixedSize(30, 30)
            b.setIcon(swatch_icon(QColor(c), "fill"))
            b.setIconSize(QSize(24, 24))
            b.setAutoRaise(True)
            b.setToolTip("Sin color" if QColor(c).alpha() == 0 else QColor(c).name())
            b.clicked.connect(lambda _=False, c=c: self._pick(QColor(c)))
            grid.addWidget(b, i // 6, i % 6)
        wa = QWidgetAction(menu)
        wa.setDefaultWidget(box)
        menu.addAction(wa)
        menu.addSeparator()
        menu.addAction("Más colores…", self._more)
        self.setMenu(menu)
        self.set_color(self._color)

    def color(self) -> QColor:
        return QColor(self._color)

    def set_color(self, c):
        self._color = QColor(c)
        self.setIcon(swatch_icon(self._color, self.mode))

    def _pick(self, c: QColor):
        self.menu().hide()
        self.set_color(c)
        self.colorPicked.emit(QColor(c))

    def _more(self):
        c = QColorDialog.getColor(self._color, self.window(), "Elegir color",
                                  QColorDialog.ShowAlphaChannel)
        if c.isValid():
            self._pick(c)
