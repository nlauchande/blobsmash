/**
 * The blobsmash merge engine, without the page around it. It works on bytes,
 * so it runs the same in a browser, a worker or Node, and never makes a
 * network request.
 */
export * from './pdf/core.js';
