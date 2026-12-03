import sys

from PySide6.QtGui import QColor, QPalette
from PySide6.QtWidgets import QApplication

from .widgets import app_icon
from .window import MainWindow


def light_palette() -> QPalette:
    pal = QPalette()
    pal.setColor(QPalette.Window, QColor("#F5F6F8"))
    pal.setColor(QPalette.WindowText, QColor("#1A1A1A"))
    pal.setColor(QPalette.Base, QColor("#FFFFFF"))
    pal.setColor(QPalette.AlternateBase, QColor("#F0F1F4"))
    pal.setColor(QPalette.Text, QColor("#1A1A1A"))
    pal.setColor(QPalette.Button, QColor("#FFFFFF"))
    pal.setColor(QPalette.ButtonText, QColor("#1A1A1A"))
    pal.setColor(QPalette.Highlight, QColor("#4262FF"))
    pal.setColor(QPalette.HighlightedText, QColor("#FFFFFF"))
    pal.setColor(QPalette.ToolTipBase, QColor("#FFFFFF"))
    pal.setColor(QPalette.ToolTipText, QColor("#1A1A1A"))
    return pal


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("WhiteBoard")
    app.setOrganizationName("WhiteBoard")
    app.setDesktopFileName("whiteboard")
    app.setStyle("Fusion")
    app.setPalette(light_palette())
    app.setWindowIcon(app_icon())
    path = sys.argv[1] if len(sys.argv) > 1 else None
    win = MainWindow(path)
    win.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
