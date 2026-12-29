/**
 * Listens to one target at a time: call the result with a target to move there, and with undefined
 * to stop. Umbraco hands a consumed context over as undefined once the element is gone, and the
 * context outlives the element, so the target to stop listening to has to be remembered.
 */
export function listener(types: readonly string[], handle: () => void): (target: EventTarget | undefined) => void {
  let current: EventTarget | undefined;
  return (target) => {
    for (const type of types) current?.removeEventListener(type, handle);
    current = target;
    for (const type of types) current?.addEventListener(type, handle);
  };
}
