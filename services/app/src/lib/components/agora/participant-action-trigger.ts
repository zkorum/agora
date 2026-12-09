/** Value-only selection callbacks do not identify their trigger, and Safari
 * need not focus a clicked button. Keyboard activation uses the focused control. */
export function createParticipantActionTrigger() {
  let click: MouseEvent | undefined;
  return {
    capture(event: MouseEvent | undefined) {
      click = event;
    },
    take(trigger?: HTMLElement | null) {
      const event = click;
      click = undefined;
      if (trigger) return trigger;
      if (
        event &&
        event.eventPhase !== Event.NONE &&
        event.target instanceof Element
      ) {
        const control = event.target.closest<HTMLElement>("button,input");
        if (control) return control;
      }
      const focused = document.activeElement;
      return focused instanceof HTMLElement ? focused : undefined;
    },
  };
}
