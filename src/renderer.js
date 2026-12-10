import {createContext} from 'react';
import Reconciler from 'react-reconciler';
import {ConcurrentRoot, DefaultEventPriority, NoEventPriority} from 'react-reconciler/constants.js';
import {budget, snapshot} from './protocol.js';

const context = Object.freeze({});
const noop = () => {};
let updatePriority = NoEventPriority;

function remove(parent, child) {
  const index = parent.children.indexOf(child);
  if (index !== -1) parent.children.splice(index, 1);
}

function append(parent, child) {
  remove(parent, child);
  parent.children.push(child);
}

function insert(parent, child, before) {
  remove(parent, child);
  parent.children.splice(parent.children.indexOf(before), 0, child);
}

const reconciler = Reconciler({
  rendererPackageName: '@uptown/cod4-react',
  isPrimaryRenderer: false,
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  supportsMicrotasks: true,
  scheduleMicrotask: queueMicrotask,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  getRootHostContext: () => context,
  getChildHostContext: () => context,
  getPublicInstance: () => null,
  prepareForCommit: () => null,
  resetAfterCommit: container => container.commit(),
  preparePortalMount: noop,
  shouldSetTextContent: () => false,
  createInstance: (type, props) => ({type, props, children: [], hidden: false}),
  createTextInstance() {
    throw new TypeError('Wrap HUD text in the Text component');
  },
  appendInitialChild: append,
  appendChild: append,
  appendChildToContainer: append,
  insertBefore: insert,
  insertInContainerBefore: insert,
  removeChild: remove,
  removeChildFromContainer: remove,
  clearContainer: container => { container.children = []; },
  finalizeInitialChildren: () => false,
  commitUpdate: (node, type, previous, props) => { node.props = props; },
  hideInstance: node => { node.hidden = true; },
  unhideInstance: node => { node.hidden = false; },
  detachDeletedInstance: noop,
  getCurrentUpdatePriority: () => updatePriority,
  setCurrentUpdatePriority: value => { updatePriority = value; },
  resolveUpdatePriority: () => updatePriority || DefaultEventPriority,
  resolveEventType: () => null,
  resolveEventTimeStamp: () => -1,
  trackSchedulerEvent: noop,
  shouldAttemptEagerTransition: () => false,
  maySuspendCommit: () => false,
  maySuspendCommitOnUpdate: () => false,
  maySuspendCommitInSyncRender: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: noop,
  suspendInstance: noop,
  waitForCommitToBeReady: () => null,
  NotPendingTransition: null,
  HostTransitionContext: createContext(null),
});

/**
 * Create a native HUD React root for programmatic rendering.
 * @param {(frame: import('@uptown/cod4-react').Frame) => void} onFrame
 * @param {import('@uptown/cod4-react').Limits & import('@uptown/cod4-react').ErrorHandler} [options]
 * @returns {import('@uptown/cod4-react').HudRoot}
 */
export function createHudRoot(onFrame, options = {}) {
  const cap = budget(options);
  const imageSlots = new WeakMap();
  const onError = options.onError ?? noop;
  let error, current, queued;
  let synchronous = false;
  let disposed = false;
  let failed = false;

  function report(cause) {
    if (synchronous) error = cause;
    onError(cause);
  }

  function abort(cause) {
    failed = true;
    report(cause);
  }

  const container = {
    children: [],
    commit() {
      try {
        const frame = snapshot(this.children.filter(node => !node.hidden), cap, imageSlots);
        if (synchronous) {
          current = frame;
          return;
        }
        // An uncaught React error may clear the tree in the same commit.
        const marker = {};
        queued = marker;
        queueMicrotask(() => {
          if (disposed || queued !== marker || failed) return;
          current = frame;
          onFrame(frame);
        });
      } catch (cause) {
        queued = undefined;
        report(cause);
      }
    },
  };
  const root = reconciler.createContainer(
    container, ConcurrentRoot, null, false, null, '', abort, noop, report, noop,
  );

  return {
    render(element) {
      if (disposed) throw new Error('HUD root is closed');
      error = undefined;
      failed = false;
      queued = undefined;
      synchronous = true;
      try {
        reconciler.updateContainerSync(element, root, null, null);
        reconciler.flushSyncWork();
      } finally {
        synchronous = false;
      }
      if (error) throw error;
      if (current) onFrame(current);
      return current;
    },
    close() {
      if (disposed) return;
      disposed = true;
      reconciler.updateContainerSync(null, root, null, null);
      reconciler.flushSyncWork();
    },
  };
}
