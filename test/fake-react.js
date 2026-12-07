/**
 * A minimal React substitute that can render the camp page in Node.
 *
 * It keeps a hook slot per call order and re-runs the component when state
 * changes, which is enough to drive the page through its loading frame into
 * its ready frame without a DOM.
 */

/**
 * Create a fake React plus a render helper.
 * @returns {{ React: object, render: (component: Function, rounds?: number) => Promise<object>, committed: () => object }} the harness.
 */
export function createFakeReact() {
  /** Persistent hook storage, keyed by hook index across renders. */
  let slots = []
  /** Index of the hook currently being claimed. */
  let cursor = 0
  /** Set when any setter ran during the last render pass. */
  let dirty = false
  /** The last committed tree. */
  let lastTree = null

  const React = {
    createElement(type, props, ...children) {
      // Like real React, the variadic children become `props.children`; a
      // component that destructures `children` from its props depends on it.
      const merged = { ...(props ?? {}) }
      if (children.length > 0) merged.children = children.length === 1 ? children[0] : children
      return { type, props: merged, children }
    },
    useState(initial) {
      const index = cursor
      cursor += 1
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      const set = value => {
        const next = typeof value === 'function' ? value(slots[index]) : value
        if (next !== slots[index]) {
          slots[index] = next
          dirty = true
        }
      }
      return [slots[index], set]
    },
    useEffect(effect) {
      const index = cursor
      cursor += 1
      if (!slots[index]) {
        slots[index] = { ran: true }
        effect()
      }
    },
    useCallback(fn) {
      // Stable per hook slot, the way React memoizes it: a fresh reference on
      // every render would re-run any effect that depends on the callback.
      const index = cursor
      cursor += 1
      if (!slots[index]) slots[index] = { fn }
      return slots[index].fn
    },
    useRef(initial) {
      const index = cursor
      cursor += 1
      if (!(index in slots)) slots[index] = { current: initial }
      return slots[index]
    },
  }

  /**
   * Render the component, letting pending promises settle between passes.
   * @param {Function} component - the page component.
   * @param {number} [rounds] - maximum render passes.
   * @returns {Promise<object>} the final tree.
   */
  async function render(component, rounds = 24) {
    // Drive a fixed number of passes, yielding to the event loop between them.
    //
    // State-change tracking proved unreliable here: a component whose effect
    // starts an async chain can schedule its setter several turns later, and a
    // poll that stops at the first `dirty` misses it. Passing every round costs
    // a few milliseconds and always converges.
    for (let pass = 0; pass < rounds; pass += 1) {
      cursor = 0
      lastTree = component()
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    return lastTree
  }






  /** @returns {object} the last rendered tree. */
  function committed() {
    return lastTree
  }

  /**
   * Render until the component stops changing phase.
   *
   * Repeatedly resets the hook cursor, calls the component, and yields to the
   * event loop so an effect's awaited loader can publish its state. Returns the
   * last tree produced.
   *
   * @param {Function} component - a zero-argument render thunk.
   * @param {number} [passes] - how many times to drive it.
   * @returns {Promise<object>} the final tree.
   */
  async function drive(component, passes = 20) {
    let tree = null
    for (let pass = 0; pass < passes; pass += 1) {
      cursor = 0
      tree = component()
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    return tree
  }

  /**
   * Expand a rendered tree into plain element nodes, calling function
   * components. Each component starts its hook reads from zero, exactly as a
   * real render does, so it binds to its own slots rather than another
   * component's.
   * @param {any} node - a rendered node.
   * @param {number} [depth] - recursion guard.
   * @returns {any} the expanded node.
   */
  function expandTree(node, depth = 0) {
    if (node === null || node === undefined || depth > 30) return node
    if (Array.isArray(node)) return node.map(child => expandTree(child, depth + 1))
    if (typeof node !== 'object') return node
    if (typeof node.type === 'function') {
      const saved = cursor
      cursor = 0
      let rendered
      try {
        rendered = node.type(node.props)
      } finally {
        cursor = saved
      }
      // Restore the cursor this component consumed so a sibling component in
      // the same tree starts from its own first hook.
      cursor = saved
      return expandTree(rendered, depth + 1)
    }
    return {
      type: node.type,
      props: node.props,
      children: Array.isArray(node.children) ? node.children.map(child => expandTree(child, depth + 1)) : [],
    }
  }

  /** @returns {number} how many hook slots this instance has claimed so far. */
  function hookCount() {
    return slots.length
  }

  return { React, render, committed, expandTree, drive, hookCount }
}

/**
 * Collect every string in a rendered tree, following function components.
 * @param {any} node - a rendered node.
 * @param {string[]} [out] - accumulator.
 * @param {number} [depth] - recursion guard.
 * @returns {string[]} every string the page would show.
 */
export function treeText(node, out = [], depth = 0) {
  if (node === null || node === undefined || depth > 24) return out
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  if (Array.isArray(node)) {
    for (const child of node) treeText(child, out, depth + 1)
    return out
  }
  if (typeof node === 'object') {
    if (Array.isArray(node.children)) for (const child of node.children) treeText(child, out, depth + 1)
    // A function component carries no children; render it to see its output.
    if (typeof node.type === 'function' && !Array.isArray(node.children)) {
      treeText(node.type(node.props), out, depth + 1)
    }
  }
  return out
}

/**
 * Whether a rendered tree contains an element with the given class name.
 * @param {any} node - a rendered node.
 * @param {string} className - the class to look for.
 * @returns {boolean} whether it appears.
 */
export function hasClass(node, className) {
  let found = false
  const visit = (current, depth) => {
    if (found || current === null || current === undefined || depth > 24) return
    if (Array.isArray(current)) {
      current.forEach(child => visit(child, depth + 1))
      return
    }
    if (typeof current !== 'object') return
    const classes = current.props?.className
    if (typeof classes === 'string' && classes.split(/\s+/).includes(className)) found = true
    if (Array.isArray(current.children)) current.children.forEach(child => visit(child, depth + 1))
    if (typeof current.type === 'function' && !Array.isArray(current.children)) visit(current.type(current.props), depth + 1)
  }
  visit(node, 0)
  return found
}

