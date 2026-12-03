"""Ventana principal: barras de herramientas, menús, archivos y portapapeles."""
from __future__ import annotations

import json
import os

from PySide6.QtCore import QByteArray, QMimeData, QPointF, QRectF, QSettings, QSize, Qt
from PySide6.QtGui import QAction, QActionGroup, QColor, QImage, QKeySequence
from PySide6.QtWidgets import (QApplication, QComboBox, QFileDialog, QLabel,
                               QMainWindow, QMenu, QMessageBox, QSizePolicy, QSpinBox,
                               QToolBar, QToolButton, QWidget)

from .items import DEFAULT_SIZES, ConnectorItem, ImageItem, PenItem, ShapeItem
from .scene import BoardScene
from .view import BoardView
from .widgets import ColorButton, app_icon, tool_icon

MIME = "application/x-whiteboard+json"
FILE_FILTER = "Tableros WhiteBoard (*.wboard);;JSON (*.json);;Todos los archivos (*)"
IMAGE_FILTER = "Imágenes (*.png *.jpg *.jpeg *.gif *.bmp *.webp *.svg)"

TOOLS = [
    ("select", "Seleccionar", "V"),
    ("hand", "Mover lienzo", "H"),
    None,
    ("sticky", "Nota adhesiva", "N"),
    ("text", "Texto", "T"),
    None,
    ("rect", "Rectángulo", "R"),
    ("rounded", "Rectángulo redondeado", "U"),
    ("ellipse", "Elipse", "O"),
    ("diamond", "Rombo", "D"),
    ("triangle", "Triángulo", "Y"),
    None,
    ("connector", "Conector / flecha", "L"),
    ("pen", "Lápiz (mano alzada)", "P"),
]

TOOL_HINTS = {
    "select": "Clic para seleccionar · arrastrá para mover · doble clic para escribir · "
              "Espacio+arrastrar o botón central para mover el lienzo · Ctrl+rueda para zoom",
    "hand": "Arrastrá para mover el lienzo",
    "sticky": "Clic o arrastrá para crear una nota adhesiva",
    "text": "Clic para escribir un texto",
    "rect": "Clic o arrastrá para dibujar (Shift = cuadrado)",
    "rounded": "Clic o arrastrá para dibujar (Shift = cuadrado)",
    "ellipse": "Clic o arrastrá para dibujar (Shift = círculo)",
    "diamond": "Clic o arrastrá para dibujar",
    "triangle": "Clic o arrastrá para dibujar",
    "connector": "Arrastrá desde una figura hasta otra para conectarlas",
    "pen": "Dibujá a mano alzada · Esc para terminar",
}

ARROWS = [("end", "Flecha  →"), ("both", "Doble  ↔"), ("none", "Línea  —")]

STYLE = """
QMainWindow { background: #F5F6F8; }
QToolBar { background: #FFFFFF; border: none; spacing: 3px; padding: 4px; }
QToolBar#tools { border-right: 1px solid #E3E4EA; }
QToolBar#props { border-bottom: 1px solid #E3E4EA; }
QToolButton { border: 1px solid transparent; border-radius: 7px; padding: 4px; }
QToolButton:hover { background: #EEF1FF; }
QToolButton:checked { background: #DDE3FF; border-color: #4262FF; }
QToolButton::menu-indicator { image: none; width: 0px; }
QStatusBar { background: #FFFFFF; border-top: 1px solid #E3E4EA; color: #555; }
QStatusBar QLabel { color: #555; }
QSpinBox, QComboBox { padding: 2px 4px; }
"""


class MainWindow(QMainWindow):
    def __init__(self, path: str | None = None):
        super().__init__()
        self.setWindowIcon(app_icon())
        self.setStyleSheet(STYLE)
        self.scene = BoardScene(self)
        self.view = BoardView(self.scene, self)
        self.setCentralWidget(self.view)
        self.filename: str | None = None
        self.settings = QSettings("WhiteBoard", "WhiteBoard")
        self._paste_count = 0
        self._syncing = False

        self._build_actions()
        self._build_menus()
        self._build_toolbars()
        self._build_statusbar()

        self.scene.historyChanged.connect(self.on_history)
        self.scene.selectionChanged.connect(self.sync_controls)
        self.scene.toolChanged.connect(self.on_tool_changed)
        self.view.zoomChanged.connect(self.on_zoom)
        self.view.customContextMenuRequested.connect(self.show_context_menu)

        self.resize(1300, 820)
        opened = False
        if path:
            opened = self.open_path(path)
        else:
            last = self.settings.value("lastFile", "")
            if last and os.path.exists(last):
                opened = self.open_path(last)
        if not opened:
            self.on_history()
        self.on_tool_changed(self.scene.tool)
        self.sync_controls()
        self.view.setFocus()

    # ------------------------------------------------------------------
    # Construcción de la interfaz
    # ------------------------------------------------------------------
    def _act(self, text, slot, shortcut=None, icon=None, tip=None):
        a = QAction(text, self)
        if icon:
            a.setIcon(tool_icon(icon))
        if shortcut:
            if isinstance(shortcut, (list, tuple)):
                a.setShortcuts([QKeySequence(s) for s in shortcut])
            else:
                a.setShortcut(QKeySequence(shortcut))
        if tip:
            a.setToolTip(tip)
        a.triggered.connect(slot)
        self.addAction(a)
        return a

    def _build_actions(self):
        K = QKeySequence
        self.a_new = self._act("&Nuevo tablero", self.new_board, K.New)
        self.a_open = self._act("&Abrir…", self.open_dialog, K.Open)
        self.a_save = self._act("&Guardar", self.save, K.Save)
        self.a_save_as = self._act("Guardar &como…", self.save_as, "Ctrl+Shift+S")
        self.a_export = self._act("&Exportar como PNG…", self.export_png, "Ctrl+E")
        self.a_quit = self._act("&Salir", self.close, K.Quit)

        self.a_undo = self._act("&Deshacer", self.scene.undo, K.Undo, "undo", "Deshacer (Ctrl+Z)")
        self.a_redo = self._act("&Rehacer", self.scene.redo, ["Ctrl+Shift+Z", "Ctrl+Y"], "redo",
                                "Rehacer (Ctrl+Shift+Z)")
        self.a_cut = self._act("Cor&tar", self.cut, K.Cut)
        self.a_copy = self._act("&Copiar", self.copy, K.Copy)
        self.a_paste = self._act("&Pegar", self.paste, K.Paste)
        self.a_dup = self._act("D&uplicar", self.duplicate, "Ctrl+D", "duplicate",
                               "Duplicar (Ctrl+D)")
        self.a_delete = self._act("&Eliminar\tSupr", self.scene.delete_selected, None, "delete",
                                  "Eliminar (Supr)")
        self.a_select_all = self._act("Seleccionar &todo", self.select_all, K.SelectAll)
        self.a_front = self._act("Traer al &frente", self.bring_front, "Ctrl+]", "front",
                                 "Traer al frente (Ctrl+])")
        self.a_back = self._act("Enviar al f&ondo", self.send_back, "Ctrl+[", "back",
                                "Enviar al fondo (Ctrl+[)")
        self.a_edit_text = self._act("Editar te&xto\tEnter", self.edit_text)

        self.a_zoom_in = self._act("A&cercar", lambda: self.view.zoom_by(1.25, False),
                                   ["Ctrl++", "Ctrl+="])
        self.a_zoom_out = self._act("A&lejar", lambda: self.view.zoom_by(0.8, False), "Ctrl+-")
        self.a_zoom_reset = self._act("Zoom &100%", lambda: self.view.set_zoom(1.0), "Ctrl+0")
        self.a_fit = self._act("&Ajustar al contenido", self.view.fit_content, "Ctrl+1", "fit",
                               "Ajustar al contenido (Ctrl+1)")
        self.a_image = self._act("&Imagen…", self.insert_image_dialog, "Ctrl+Shift+I", "image",
                                 "Insertar imagen (Ctrl+Shift+I)")

        self.tool_group = QActionGroup(self)
        self.tool_group.setExclusive(True)
        self.tool_actions = {}
        for entry in TOOLS:
            if entry is None:
                continue
            name, label, key = entry
            a = QAction(tool_icon(name), f"{label}\t{key}", self)
            a.setToolTip(f"{label} ({key})")
            a.setCheckable(True)
            a.triggered.connect(lambda _=False, n=name: self.choose_tool(n))
            self.tool_group.addAction(a)
            self.tool_actions[name] = a

    def _build_menus(self):
        mb = self.menuBar()
        m = mb.addMenu("&Archivo")
        for a in (self.a_new, self.a_open, None, self.a_save, self.a_save_as, None,
                  self.a_export, None, self.a_quit):
            m.addSeparator() if a is None else m.addAction(a)
        m = mb.addMenu("&Editar")
        for a in (self.a_undo, self.a_redo, None, self.a_cut, self.a_copy, self.a_paste,
                  self.a_dup, self.a_delete, None, self.a_select_all, self.a_edit_text, None,
                  self.a_front, self.a_back):
            m.addSeparator() if a is None else m.addAction(a)
        m = mb.addMenu("&Insertar")
        for entry in TOOLS:
            if entry is not None and entry[0] not in ("select", "hand"):
                m.addAction(self.tool_actions[entry[0]])
        m.addSeparator()
        m.addAction(self.a_image)
        m = mb.addMenu("&Ver")
        for a in (self.a_zoom_in, self.a_zoom_out, self.a_zoom_reset, self.a_fit):
            m.addAction(a)
        m = mb.addMenu("A&yuda")
        m.addAction("Atajos de teclado", self.show_shortcuts)

    def _build_toolbars(self):
        tools = QToolBar("Herramientas", self)
        tools.setObjectName("tools")
        tools.setMovable(False)
        tools.setIconSize(QSize(26, 26))
        tools.setOrientation(Qt.Vertical)
        for entry in TOOLS:
            if entry is None:
                tools.addSeparator()
            else:
                tools.addAction(self.tool_actions[entry[0]])
        tools.addSeparator()
        tools.addAction(self.a_image)
        self.addToolBar(Qt.LeftToolBarArea, tools)

        props = QToolBar("Propiedades", self)
        props.setObjectName("props")
        props.setMovable(False)
        props.setIconSize(QSize(22, 22))
        props.addAction(self.a_undo)
        props.addAction(self.a_redo)
        props.addSeparator()

        props.addWidget(QLabel(" Relleno "))
        self.fill_btn = ColorButton("fill", "Color de relleno")
        self.fill_btn.colorPicked.connect(lambda c: self.apply_style(fill=c))
        props.addWidget(self.fill_btn)

        props.addWidget(QLabel("  Borde "))
        self.stroke_btn = ColorButton("stroke", "Color de borde / línea")
        self.stroke_btn.colorPicked.connect(lambda c: self.apply_style(stroke=c))
        props.addWidget(self.stroke_btn)
        self.width_spin = QSpinBox()
        self.width_spin.setRange(0, 30)
        self.width_spin.setSuffix(" px")
        self.width_spin.setToolTip("Grosor del borde / línea")
        self.width_spin.valueChanged.connect(lambda v: self.apply_style(stroke_width=v))
        props.addWidget(self.width_spin)

        props.addWidget(QLabel("  Texto "))
        self.text_btn = ColorButton("text", "Color del texto")
        self.text_btn.colorPicked.connect(lambda c: self.apply_style(text_color=c))
        props.addWidget(self.text_btn)
        self.size_spin = QSpinBox()
        self.size_spin.setRange(6, 300)
        self.size_spin.setToolTip("Tamaño del texto")
        self.size_spin.valueChanged.connect(lambda v: self.apply_style(font_size=v))
        props.addWidget(self.size_spin)
        self.bold_btn = QToolButton()
        self.bold_btn.setText("B")
        self.bold_btn.setCheckable(True)
        self.bold_btn.setToolTip("Negrita")
        self.bold_btn.setFocusPolicy(Qt.NoFocus)
        f = self.bold_btn.font()
        f.setBold(True)
        f.setPointSize(f.pointSize() + 2)
        self.bold_btn.setFont(f)
        self.bold_btn.toggled.connect(lambda v: self.apply_style(bold=v))
        props.addWidget(self.bold_btn)

        props.addWidget(QLabel("  Conector "))
        self.arrow_combo = QComboBox()
        self.arrow_combo.setFocusPolicy(Qt.NoFocus)
        for key, label in ARROWS:
            self.arrow_combo.addItem(label, key)
        self.arrow_combo.setToolTip("Tipo de punta de los conectores")
        self.arrow_combo.currentIndexChanged.connect(
            lambda i: self.apply_style(arrow=self.arrow_combo.itemData(i)))
        props.addWidget(self.arrow_combo)
        props.addSeparator()
        for a in (self.a_front, self.a_back, self.a_dup, self.a_delete):
            props.addAction(a)
        spacer = QWidget()
        spacer.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Preferred)
        props.addWidget(spacer)
        props.addAction(self.a_fit)
        self.addToolBar(Qt.TopToolBarArea, props)
        for tb in (tools, props):
            for btn in tb.findChildren(QToolButton):
                btn.setFocusPolicy(Qt.NoFocus)

    def _build_statusbar(self):
        sb = self.statusBar()
        self.hint_label = QLabel()
        sb.addWidget(self.hint_label, 1)
        for text, slot, tip in (("−", lambda: self.view.zoom_by(0.8, False), "Alejar (Ctrl+-)"),
                                (None, None, None),
                                ("+", lambda: self.view.zoom_by(1.25, False), "Acercar (Ctrl++)")):
            if text is None:
                self.zoom_btn = QToolButton()
                self.zoom_btn.setText("100%")
                self.zoom_btn.setToolTip("Volver a 100% (Ctrl+0)")
                self.zoom_btn.setFocusPolicy(Qt.NoFocus)
                self.zoom_btn.setMinimumWidth(56)
                self.zoom_btn.clicked.connect(lambda: self.view.set_zoom(1.0))
                sb.addPermanentWidget(self.zoom_btn)
                continue
            b = QToolButton()
            b.setText(text)
            b.setToolTip(tip)
            b.setFocusPolicy(Qt.NoFocus)
            b.clicked.connect(slot)
            sb.addPermanentWidget(b)

    # ------------------------------------------------------------------
    # Estado
    # ------------------------------------------------------------------
    def choose_tool(self, name: str):
        self.scene.set_tool(name)
        self.view.setFocus()

    def on_tool_changed(self, tool: str):
        a = self.tool_actions.get(tool)
        if a is not None:
            a.setChecked(True)
        self.hint_label.setText(TOOL_HINTS.get(tool, ""))

    def on_zoom(self, z: float):
        self.zoom_btn.setText(f"{round(z * 100)}%")

    def on_history(self):
        self.a_undo.setEnabled(self.scene.can_undo())
        self.a_redo.setEnabled(self.scene.can_redo())
        name = os.path.basename(self.filename) if self.filename else "Sin título"
        mark = " •" if self.scene.is_modified() else ""
        self.setWindowTitle(f"{name}{mark} — WhiteBoard")

    def sync_controls(self):
        """Refleja en la barra de propiedades el estilo del elemento seleccionado."""
        sel = self.scene.selected_board_items()
        d = self.scene.defaults
        fill, stroke, width = QColor(d["fill"]), QColor(d["stroke"]), d["stroke_width"]
        text_color, size, bold, arrow = QColor(d["text_color"]), d["font_size"], d["bold"], d["arrow"]
        shape = next((i for i in sel if isinstance(i, ShapeItem)), None)
        line = next((i for i in sel if isinstance(i, (ConnectorItem, PenItem))), None)
        if shape is not None:
            fill, stroke, width = shape.fill, shape.stroke, int(shape.stroke_width)
            text_color, size, bold = shape.text_color, shape.font_size, shape.bold
        elif line is not None:
            stroke, width = line.stroke, int(line.stroke_width)
        conn = next((i for i in sel if isinstance(i, ConnectorItem)), None)
        if conn is not None:
            arrow = conn.arrow
        self._syncing = True
        try:
            self.fill_btn.set_color(fill)
            self.stroke_btn.set_color(stroke)
            self.width_spin.setValue(width)
            self.text_btn.set_color(text_color)
            self.size_spin.setValue(size)
            self.bold_btn.setChecked(bold)
            idx = next((i for i, (k, _) in enumerate(ARROWS) if k == arrow), 0)
            self.arrow_combo.setCurrentIndex(idx)
        finally:
            self._syncing = False

    def apply_style(self, **kw):
        if self._syncing:
            return
        kw = {k: (v.name(QColor.HexArgb) if isinstance(v, QColor) else v) for k, v in kw.items()}
        sel = self.scene.selected_board_items()
        if not sel:
            # Sin selección: cambia el estilo de los próximos elementos.
            self.scene.defaults.update(kw)
            return
        for it in sel:
            it.set_style(**kw)
        self.scene.commit()

    # ------------------------------------------------------------------
    # Edición
    # ------------------------------------------------------------------
    def select_all(self):
        self.scene.select_all()

    def edit_text(self):
        sel = self.scene.selected_board_items()
        if len(sel) == 1 and isinstance(sel[0], ShapeItem):
            sel[0].start_editing(select_all=True)

    def bring_front(self):
        self.scene.bring_to_front(self.scene.selected_board_items())

    def send_back(self):
        self.scene.send_to_back(self.scene.selected_board_items())

    def copy(self):
        items = self.scene.selected_board_items()
        if not items:
            return False
        data = self.scene.serialize(items, with_assets=True)
        md = QMimeData()
        md.setData(MIME, QByteArray(json.dumps(data).encode("utf-8")))
        texts = [i.text for i in items if isinstance(i, ShapeItem) and i.text]
        if texts:
            md.setText("\n".join(texts))
        QApplication.clipboard().setMimeData(md)
        self._paste_count = 0
        return True

    def cut(self):
        if self.copy():
            self.scene.delete_selected()

    def _paste_target(self) -> QPointF:
        return self.view.cursor_scene() or self.view.center_scene()

    def paste(self):
        md = QApplication.clipboard().mimeData()
        if md is None:
            return
        if md.hasFormat(MIME):
            data = json.loads(bytes(md.data(MIME)).decode("utf-8"))
            self._paste_count += 1
            off = 24 * self._paste_count
            self.scene.paste_data(data, QPointF(off, off))
        elif md.hasImage():
            img = QImage(QApplication.clipboard().image())
            if not img.isNull():
                self.scene.add_image(self.scene.store_qimage(img), self._paste_target())
        elif md.hasUrls() and any(u.isLocalFile() for u in md.urls()):
            pos = self._paste_target()
            for u in md.urls():
                if u.isLocalFile():
                    self.insert_image_file(u.toLocalFile(), pos)
        elif md.hasText() and md.text().strip():
            it = self.scene.add_text(self._paste_target(), md.text(), edit=False)
            it.setSelected(True)
            self.scene.commit()

    def duplicate(self):
        if self.view.is_editing():
            return
        items = self.scene.selected_board_items()
        if items:
            self.scene.paste_data(self.scene.serialize(items), QPointF(24, 24))

    def show_context_menu(self, pos):
        if self.view.is_editing():
            return
        spos = self.view.mapToScene(pos)
        hit = None
        for it in self.scene.items(spos):
            it = getattr(it, "owner", it)
            if isinstance(it, (ShapeItem, ImageItem, ConnectorItem, PenItem)):
                hit = it
                break
        m = QMenu(self)
        if hit is not None:
            if not hit.isSelected():
                self.scene.clearSelection()
                hit.setSelected(True)
            if isinstance(hit, ShapeItem):
                m.addAction(self.a_edit_text)
                m.addSeparator()
            for a in (self.a_cut, self.a_copy, self.a_paste, self.a_dup, None,
                      self.a_front, self.a_back, None, self.a_delete):
                m.addSeparator() if a is None else m.addAction(a)
        else:
            m.addAction(self.a_paste)
            m.addAction("Nota adhesiva aquí", lambda: self._sticky_at(spos))
            m.addAction("Texto aquí", lambda: self.scene.add_text(spos))
            m.addAction(self.a_image)
            m.addSeparator()
            m.addAction(self.a_select_all)
            m.addAction(self.a_fit)
        m.exec(self.view.viewport().mapToGlobal(pos))

    def _sticky_at(self, pos: QPointF):
        w, h = DEFAULT_SIZES["sticky"]
        it = self.scene.make_shape("sticky", QRectF(pos.x() - w / 2, pos.y() - h / 2, w, h))
        self.scene.clearSelection()
        it.setSelected(True)
        it.start_editing()

    # ------------------------------------------------------------------
    # Imágenes
    # ------------------------------------------------------------------
    def insert_image_file(self, path: str, pos: QPointF) -> bool:
        try:
            with open(path, "rb") as fh:
                data = fh.read()
        except OSError:
            return False
        if QImage.fromData(data).isNull():
            return False
        key = self.scene.store_image_bytes(data)
        return self.scene.add_image(key, pos) is not None

    def insert_image_dialog(self):
        path, _ = QFileDialog.getOpenFileName(self, "Insertar imagen", self._last_dir(),
                                              IMAGE_FILTER)
        if path:
            if not self.insert_image_file(path, self.view.center_scene()):
                QMessageBox.warning(self, "WhiteBoard", "No se pudo abrir la imagen.")

    # ------------------------------------------------------------------
    # Archivos
    # ------------------------------------------------------------------
    def _last_dir(self) -> str:
        if self.filename:
            return os.path.dirname(self.filename)
        return self.settings.value("lastDir", os.path.expanduser("~"))

    def maybe_save(self) -> bool:
        self.scene.setFocusItem(None)
        self.scene.commit()
        if not self.scene.is_modified():
            return True
        r = QMessageBox.question(
            self, "WhiteBoard", "El tablero tiene cambios sin guardar. ¿Querés guardarlos?",
            QMessageBox.Save | QMessageBox.Discard | QMessageBox.Cancel, QMessageBox.Save)
        if r == QMessageBox.Save:
            return self.save()
        return r == QMessageBox.Discard

    def new_board(self):
        if not self.maybe_save():
            return
        self.scene.load({})
        self.scene.reset_history()
        self.filename = None
        self.settings.setValue("lastFile", "")
        self.view.set_zoom(1.0)
        self.view.centerOn(0, 0)
        self.on_history()

    def open_dialog(self):
        if not self.maybe_save():
            return
        path, _ = QFileDialog.getOpenFileName(self, "Abrir tablero", self._last_dir(), FILE_FILTER)
        if path:
            self.open_path(path)

    def open_path(self, path: str) -> bool:
        try:
            with open(path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
        except (OSError, ValueError) as exc:
            QMessageBox.warning(self, "WhiteBoard", f"No se pudo abrir el archivo:\n{exc}")
            return False
        self.scene.load(data)
        self.scene.reset_history()
        self.filename = os.path.abspath(path)
        self._remember(self.filename)
        self.view.fit_content()
        self.on_history()
        return True

    def save(self) -> bool:
        if not self.filename:
            return self.save_as()
        return self._write(self.filename)

    def save_as(self) -> bool:
        start = self.filename or os.path.join(self._last_dir(), "tablero.wboard")
        path, _ = QFileDialog.getSaveFileName(self, "Guardar tablero", start, FILE_FILTER)
        if not path:
            return False
        if not os.path.splitext(path)[1]:
            path += ".wboard"
        return self._write(path)

    def _write(self, path: str) -> bool:
        self.scene.setFocusItem(None)
        self.scene.commit()
        data = self.scene.serialize(with_assets=True)
        tmp = path + ".tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(data, fh, ensure_ascii=False, indent=1)
            os.replace(tmp, path)
        except OSError as exc:
            QMessageBox.warning(self, "WhiteBoard", f"No se pudo guardar:\n{exc}")
            return False
        self.filename = os.path.abspath(path)
        self._remember(self.filename)
        self.scene.mark_saved()
        self.statusBar().showMessage(f"Guardado en {self.filename}", 4000)
        return True

    def _remember(self, path: str):
        self.settings.setValue("lastFile", path)
        self.settings.setValue("lastDir", os.path.dirname(path))

    def export_png(self):
        if not self.scene.board_items():
            QMessageBox.information(self, "WhiteBoard", "El tablero está vacío.")
            return
        base = os.path.splitext(os.path.basename(self.filename or "tablero"))[0]
        path, _ = QFileDialog.getSaveFileName(self, "Exportar como PNG",
                                              os.path.join(self._last_dir(), base + ".png"),
                                              "Imagen PNG (*.png)")
        if not path:
            return
        if not path.lower().endswith(".png"):
            path += ".png"
        if self.scene.export_png(path):
            self.statusBar().showMessage(f"Exportado a {path}", 4000)
        else:
            QMessageBox.warning(self, "WhiteBoard", "No se pudo exportar la imagen.")

    def show_shortcuts(self):
        QMessageBox.information(self, "Atajos de teclado", (
            "Herramientas:  V seleccionar · H mano · N nota · T texto · R rectángulo · "
            "U redondeado · O elipse · D rombo · Y triángulo · L conector · P lápiz\n\n"
            "Lienzo:  Espacio + arrastrar o botón central = mover · rueda = desplazar · "
            "Ctrl + rueda = zoom · Ctrl+0 = 100% · Ctrl+1 = ajustar\n\n"
            "Edición:  doble clic o Enter = escribir · Esc = terminar · Supr = eliminar · "
            "Ctrl+D = duplicar · Ctrl+C / Ctrl+V = copiar / pegar · flechas = mover "
            "(Shift = 10 px) · Ctrl+] / Ctrl+[ = frente / fondo\n\n"
            "Figuras:  Shift al dibujar = proporciones iguales · Shift al redimensionar = "
            "mantener proporción · arrastrá los extremos de un conector para reconectarlo\n\n"
            "Pegá o arrastrá imágenes directamente sobre el lienzo."))

    def closeEvent(self, e):
        if self.maybe_save():
            e.accept()
        else:
            e.ignore()
