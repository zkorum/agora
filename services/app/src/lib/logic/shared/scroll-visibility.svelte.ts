interface CreateScrollVisibilityParams {
  threshold?: number;
  hideDistance?: number;
}

export function createScrollVisibility({
  threshold = 50,
  hideDistance = 0,
}: CreateScrollVisibilityParams = {}) {
  let hidden = $state(false);
  let lastScrollY = 0;
  let start = 0;

  function reveal(position: number) {
    hidden = false;
    start = lastScrollY = position;
  }

  function update(currentScrollY: number) {
    if (currentScrollY < lastScrollY) {
      reveal(currentScrollY);
      return;
    }
    hidden =
      currentScrollY >= threshold && currentScrollY - start >= hideDistance;
    lastScrollY = currentScrollY;
  }

  return {
    get hidden() {
      return hidden;
    },
    reveal,
    update,
  };
}
