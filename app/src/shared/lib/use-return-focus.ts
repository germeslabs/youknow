import * as React from "react";

type FocusHandlers = {
	onOpenAutoFocus?: (event: Event) => void;
	onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Returns the focus to the element that had it before the window opened. Radix knows only its own trigger,
 * so a window opened through `open` would drop the focus. If that element is gone, Radix decides.
 */
export function useReturnFocus({
	onOpenAutoFocus,
	onCloseAutoFocus,
}: FocusHandlers): Required<FocusHandlers> {
	const opener = React.useRef<Element>(null);
	return {
		onOpenAutoFocus: (event) => {
			opener.current = document.activeElement;
			onOpenAutoFocus?.(event);
		},
		onCloseAutoFocus: (event) => {
			onCloseAutoFocus?.(event);
			const element = opener.current;
			if (event.defaultPrevented || element === document.body) return;
			if (!(element instanceof HTMLElement) || !element.isConnected) return;
			event.preventDefault();
			element.focus();
		},
	};
}
