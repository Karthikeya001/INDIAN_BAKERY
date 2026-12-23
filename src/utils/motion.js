// Motion primitives aligned with the design spec:
// Ease-out entrances: cubic-bezier(0.22, 1, 0.36, 1)
// Tactile pops: spring(stiffness: 300, damping: 24)

export const EASE_OUT = [0.22, 1, 0.36, 1];

export const SPRING_POP = {
  type: 'spring',
  stiffness: 300,
  damping: 24,
};

export const PRESS_SPRING = {
  type: 'spring',
  stiffness: 420,
  damping: 26,
};

export const PRESS_TAP = {
  scale: 0.96,
  transition: { duration: 0.15, ease: EASE_OUT },
};

export const FLOAT_LOOP = (duration = 4.8, y = 7) => ({
  y: [-y, y, -y],
  rotate: [-1.2, 1.2, -1.2],
  transition: {
    duration,
    repeat: Infinity,
    ease: 'easeInOut',
  },
});
