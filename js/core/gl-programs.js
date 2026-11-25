/**
 * Shader programs compiled in the background
 * Asking WebGL for a program's link status makes the page wait until the driver has finished
 * compiling it. The hero's main shader alone took 1.3 to 2.3s with no shader cache (a first
 * visit, incognito), freezing the page during the preloader. So every program is started here
 * without asking, and a module reads it only once KHR_parallel_shader_compile reports it done
 * (without that extension, a program counts as done at once and the first read waits, as
 * before, but no longer inside module setup).
 *
 * Every program started is also counted for the preloader: shaderProgress() is the share done,
 * which its bar shows alongside the video's buffering, so the compiling happens during the logo
 * intro and the panel only leaves once the effects can draw.
 */

const started = []; // { gl, program, done }
const extensions = new WeakMap();

const parallelOf = (gl) => {
  if (!extensions.has(gl)) extensions.set(gl, gl.getExtension('KHR_parallel_shader_compile'));
  return extensions.get(gl);
};

/* Compiles and links a program from two sources without waiting. `attribute` is bound to
   location 0 (null skips it). */
export function startProgram(gl, vertexText, fragmentText, attribute = 'aPos') {
  const program = gl.createProgram();
  [[gl.VERTEX_SHADER, vertexText], [gl.FRAGMENT_SHADER, fragmentText]].forEach(([type, text]) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  });
  if (attribute) gl.bindAttribLocation(program, 0, attribute);
  gl.linkProgram(program);
  started.push({ gl, program, done: false });
  return program;
}

/* Whether the driver has finished a program, without waiting. */
function isDone(gl, program) {
  const parallel = parallelOf(gl);
  return !parallel || gl.isContextLost() || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) === true;
}

/* Whether every program in the list has finished compiling, without waiting. */
export function programsDone(gl, programs) {
  return programs.every((program) => isDone(gl, program));
}

/* The program if it linked, else null. Call once programsDone() is true. */
export function linkedProgram(gl, program) {
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  // A failed program says why in the console (each shader's log, then the link's).
  if (!gl.isContextLost()) {
    const logs = (gl.getAttachedShaders(program) || []).map((shader) => gl.getShaderInfoLog(shader)).filter(Boolean);
    console.warn('WebGL program failed:', ...logs, gl.getProgramInfoLog(program));
  }
  return null;
}

/* Calls `build(programs)` with each program linked or null, on the first tick all are done. */
export function whenProgramsDone(gl, programs, build, ticker) {
  const wait = () => {
    if (!programsDone(gl, programs)) return;
    ticker.remove(wait);
    build(programs.map((program) => linkedProgram(gl, program)));
  };
  ticker.add(wait);
}

/* A renderer ({ draw, upload, markDirty, lost }) whose programs are still compiling: calls do
   nothing until they are done, then `build(programs)` makes the real one (null if a program
   failed, which reads as lost). */
export function deferRenderer(gl, programs, build) {
  let real = null;
  let failed = false;
  const ready = () => {
    if (real || failed || !programsDone(gl, programs)) return real;
    const linked = programs.map((program) => linkedProgram(gl, program));
    real = linked.every(Boolean) ? build(linked) : null;
    failed = !real;
    return real;
  };
  return {
    get lost() { return failed || (real ? real.lost : gl.isContextLost()); },
    draw: (...args) => ready()?.draw(...args),
    upload: (...args) => ready()?.upload(...args),
    markDirty: (...args) => ready()?.markDirty(...args),
  };
}

/* The share of programs started so far that have finished compiling, 0 to 1 (1 with none). */
export function shaderProgress() {
  if (!started.length) return 1;
  let done = 0;
  started.forEach((entry) => {
    if (!entry.done) entry.done = isDone(entry.gl, entry.program);
    if (entry.done) done += 1;
  });
  return done / started.length;
}
