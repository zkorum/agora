interface SectionTarget<Section extends string> {
  section: Section;
  target: HTMLElement;
}

export function createSettingsSectionScroller<Section extends string>({
  id,
  sections,
  onActiveChange,
}: {
  id: string;
  sections: () => readonly { id: Section }[];
  onActiveChange: (section: Section) => void;
}) {
  let panel: HTMLElement | undefined;
  let selectedScrollTop: number | undefined;

  function findTarget(targetId: string) {
    return (
      panel?.querySelector<HTMLElement>(`#${CSS.escape(targetId)}`) ?? undefined
    );
  }

  function scrollEdge(node: HTMLElement) {
    const padding = Number.parseFloat(getComputedStyle(node).scrollPaddingTop);
    return (
      node.getBoundingClientRect().top +
      (Number.isFinite(padding) ? padding : 0)
    );
  }

  function reveal({
    section,
    targetId = `${id}-${section}`,
  }: {
    section: Section;
    targetId?: string;
  }) {
    const target = findTarget(targetId);
    if (!panel || !target) return false;
    const top =
      panel.scrollTop + target.getBoundingClientRect().top - scrollEdge(panel);
    panel.scrollTo({ top, behavior: "instant" });
    // Two sections near the end can land at the same scroll limit. Keep the
    // requested section selected until the user actually moves the panel.
    selectedScrollTop = panel.scrollTop;
    onActiveChange(section);
    target.focus({ preventScroll: true });
    return target.ownerDocument.activeElement === target;
  }

  function attach(node: HTMLElement) {
    panel = node;
    const targets: SectionTarget<Section>[] = [];
    for (const section of sections()) {
      const target = findTarget(`${id}-${section.id}`);
      if (target) targets.push({ section: section.id, target });
    }
    let frame = 0;
    function update() {
      frame = 0;
      if (node.scrollTop === selectedScrollTop) return;
      selectedScrollTop = undefined;
      let current = targets.at(0);
      if (
        node.scrollTop > 0 &&
        node.scrollHeight - node.clientHeight - node.scrollTop <= 1
      ) {
        current = targets.at(-1);
      } else {
        const edge = scrollEdge(node) + 4;
        for (const entry of targets) {
          if (entry.target.getBoundingClientRect().top > edge) break;
          current = entry;
        }
      }
      if (current) onActiveChange(current.section);
    }
    function scheduleUpdate() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    node.addEventListener("scroll", scheduleUpdate, { passive: true });
    return () => {
      node.removeEventListener("scroll", scheduleUpdate);
      cancelAnimationFrame(frame);
      panel = undefined;
      selectedScrollTop = undefined;
    };
  }

  return { attach, reveal, findTarget };
}
