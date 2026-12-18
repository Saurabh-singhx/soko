// Largest notification width (430 + 4) and expanded Hub height, in DIPs.
// Keeping this surface stationary prevents the compositor from displaying an
// old frame at the new origin while the renderer is drawing the next frame.
const ISLAND_HOST = Object.freeze({ width: 434, height: 516 });

function createIslandResizer(win, getPosition, useShape = false) {
  const resizeBounds = createBoundsResizer(win, getPosition);
  function resize(width, height) {
    if (resize.usesShape) {
      try {
        if (width <= ISLAND_HOST.width && height <= ISLAND_HOST.height) {
          // At fractional display scales, the compositor may round the actual
          // viewport a few DIPs wider than the requested BrowserWindow.
          const x = Math.max(0, Math.round((win.getContentSize()[0] - width) / 2));
          // setShape clips both drawing and mouse input to the requested area.
          win.setShape([{ x, y: 0, width, height }]);
          return;
        }
      } catch (error) {
        console.warn('[Soko Desktop] Window shaping unavailable:', error.message);
      }
      // Release any previous clip before switching to ordinary window bounds.
      resize.usesShape = false;
      try { win.setShape([]); } catch {}
    }
    resizeBounds(width, height);
  }
  resize.usesShape = useShape && typeof win.setShape === 'function';
  return resize;
}

// A transparent BrowserWindow still intercepts clicks across its native bounds.
// Check the actual window after a resize, since an in-flight expansion can land
// late. Only the latest request may retry, using the current drag position.
function createBoundsResizer(win, getPosition) {
  let check;
  return (width, height) => {
    clearTimeout(check);
    const apply = (current) => {
      try {
        if (current.width !== width) {
          win.setBounds({ ...getPosition(width), width, height }, false);
        } else {
          // Avoid repositioning a pinned window for height-only changes.
          win.setSize(width, height, false);
        }
      } catch (error) {
        console.warn('[Soko Desktop] Could not resize island:', error.message);
      }
    };

    apply(win.getBounds());

    check = setTimeout(() => {
      if (win.isDestroyed()) return;
      const actual = win.getBounds();
      if (actual.width !== width || actual.height !== height) apply(actual);
    }, 100);
  };
}

module.exports = { ISLAND_HOST, createIslandResizer };
