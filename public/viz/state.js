// state.js — shared mutable render state. Stable references: MUTATE these, never
// reassign the bindings (other modules hold the same reference). For arrays, clear
// in place with `.length = 0` rather than rebinding to a new array.

export const agents = new Map();  // agentId -> character
export const groups = new Map();  // key -> { kind, session, project, label, desc, members, lingerStart }
export const wfMeta = new Map();  // wf group -> { name, description }

// camera scroll (the canvas is viewport-sized; we offset all drawing by cam.scrollY)
export const cam = { scrollY: 0, contentH: 0, scrollTarget: null }; // scrollTarget {session} → ease into view

// pointer + expand interaction. pinned = {key} of a bubble pinned open.
export const pointer = { x: -1, y: -1, pinned: null };

// rebuilt each frame (cleared via bubbleHits.length=0): {key, x, y, w, h, full, accent} in SCREEN space
export const bubbleHits = [];
