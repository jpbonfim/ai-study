/**
 * Handlers of the system "back" action (Android back button / gesture), most recent first.
 * Something open over the page (the mobile drawer) registers a handler that closes it; only when
 * no handler takes the action does back navigate through history.
 */
type BackHandler = () => boolean;

const handlers: BackHandler[] = [];

/** Registers a handler returning true when it consumed the action. Returns its unregister function. */
export function pushBackHandler(handler: BackHandler): () => void {
  handlers.push(handler);
  return () => {
    const index = handlers.lastIndexOf(handler);
    if (index !== -1) handlers.splice(index, 1);
  };
}

/** Offers the back action to the registered handlers; true when one consumed it. */
export function consumeBackAction(): boolean {
  for (let i = handlers.length - 1; i >= 0; i--) {
    if (handlers[i]?.()) return true;
  }
  return false;
}
