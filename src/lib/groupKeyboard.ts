/** Framework-neutral keyboard event used by field-group review controls. */
export interface GroupKeyboardEvent {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

/** Active field-group state required to route a key command. */
export interface GroupKeyboardContext {
  componentId: string | null;
  occurrenceId: string | null;
  hasTokenSelection: boolean;
  hasGroupContext: boolean;
}

/** Field-group commands supplied by the caller's store integration. */
export interface GroupKeyboardCommands {
  verifyComponent(componentId: string): void;
  verifyOccurrence(occurrenceId: string): void;
  next(): void;
  previous(): void;
  clearTokenSelection(): void;
  exit(): void;
  markMissing(advance: boolean): void;
  restore(): void;
  applyAttribution(): void;
}

/**
 * Routes field-group review keys and consumes only commands it owns.
 * Ctrl/Cmd+Enter intentionally remains available to the page submit owner.
 */
export function routeGroupKeyDown(
  event: GroupKeyboardEvent,
  context: GroupKeyboardContext,
  commands: GroupKeyboardCommands
): 'handled' | 'ignored' {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') return 'ignored';

  let handled = false;
  if (event.key === 'Enter' && event.shiftKey && context.occurrenceId) {
    commands.verifyOccurrence(context.occurrenceId);
    commands.next();
    handled = true;
  } else if (event.key === 'Enter' && context.componentId) {
    commands.verifyComponent(context.componentId);
    commands.next();
    handled = true;
  } else if (event.key === 'Tab' && context.componentId) {
    if (event.shiftKey) commands.previous(); else commands.next();
    handled = true;
  } else if (event.key === 'Escape' && context.hasTokenSelection) {
    commands.clearTokenSelection();
    handled = true;
  } else if (event.key === 'Escape' && context.hasGroupContext) {
    commands.exit();
    handled = true;
  } else if (
    event.key.toLowerCase() === 'm' &&
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  ) {
    commands.markMissing(!!event.shiftKey);
    handled = true;
  } else if (
    event.key.toLowerCase() === 'z' &&
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey
  ) {
    commands.restore();
    handled = true;
  } else if (
    event.key.toLowerCase() === 'l' &&
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    context.hasTokenSelection
  ) {
    commands.applyAttribution();
    handled = true;
  }

  if (!handled) return 'ignored';
  event.preventDefault();
  event.stopPropagation();
  return 'handled';
}
