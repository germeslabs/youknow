import * as React from "react";

/**
 * React resets a form after its action, also when the action returns an error. The browser then goes back to
 * the default choice, but React updates only the current one, so the screen would stop matching the state.
 * `keepDefault` copies the current choice into the default one after every render. Returns the ref for the
 * element and still fills the ref of the caller.
 */
export function useFormReset<Element extends HTMLElement>(
	ref: React.Ref<Element> | undefined,
	keepDefault: (element: Element) => void,
) {
	const own = React.useRef<Element>(null);
	React.useImperativeHandle(ref, () => own.current as Element, []);
	React.useLayoutEffect(() => {
		if (own.current) keepDefault(own.current);
	});
	return own;
}

/** The same for a radio button in a list, where a hook cannot be called: `ref={keepDefaultChecked(checked)}`. */
export function keepDefaultChecked(checked: boolean) {
	return (input: HTMLInputElement | null) => {
		if (input) input.defaultChecked = checked;
	};
}
