// jsdom has no layout, so nothing ever changes its size.
globalThis.ResizeObserver??=class{observe(){}unobserve(){}disconnect(){}};
