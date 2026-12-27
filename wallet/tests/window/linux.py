"""Speaks AT-SPI, the accessibility interface of Linux desktops, for linux.ts.

linux.py texts <pid>          prints what can be read in the visible windows of the app, one line per element
linux.py press <pid> <name>   presses the button with this name
"""

import sys

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib  # noqa: E402

BUTTONS = {
    Atspi.Role.PUSH_BUTTON,
    Atspi.Role.TOGGLE_BUTTON,
    Atspi.Role.PAGE_TAB,
    Atspi.Role.LINK,
}


def children(element):
    return filter(None, map(element.get_child_at_index, range(element.get_child_count())))


def visible(element, in_page=False):
    """The element and everything in it that is on the screen. The page is in another process, but in the same tree."""
    in_page = in_page or element.get_role() == Atspi.Role.DOCUMENT_WEB
    # The boxes of GTK around the page always say that they are hidden.
    if in_page and not element.get_state_set().contains(Atspi.StateType.SHOWING):
        return
    yield element
    for child in children(element):
        yield from visible(child, in_page)


def elements(pid):
    for app in children(Atspi.get_desktop(0)):
        try:
            if app.get_process_id() != pid:
                continue
        except GLib.Error:
            continue  # Another program that has just ended.
        for window in children(app):
            if window.get_state_set().contains(Atspi.StateType.SHOWING):
                yield from visible(window)


def text(element):
    if element.get_role() == Atspi.Role.LANDMARK:
        return element.get_name() or ""  # Its text is all that is inside, once more.
    content = element.get_name() or ""
    if not content and "Text" in element.get_interfaces():
        content = Atspi.Text.get_text(element, 0, -1)
    # A placeholder stands where another element is inside the text.
    return " ".join(content.replace("\ufffc", " ").split())


def main():
    command, pid, *rest = sys.argv[1:]
    if command == "texts":
        print("\n".join(filter(None, map(text, elements(int(pid))))))
        return
    [name] = rest
    for element in elements(int(pid)):
        if element.get_role() in BUTTONS and text(element) == name:
            if Atspi.Action.do_action(element, 0):
                return
            sys.exit(f"{name!r} cannot be pressed")
    sys.exit(f"There is no button {name!r}")


main()
