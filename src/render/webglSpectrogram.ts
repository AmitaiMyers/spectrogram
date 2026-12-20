import { STORED_MAX_DB, STORED_MIN_DB, type SpectrogramImage } from "./levels";

/**
 * Draws a spectrogram on a WebGL2 canvas.
 *
 * Levels live in one R8 texture: width = frequency bins, height = time columns.
 * Live mode treats the rows as a ring buffer, so adding a column is a single
 * one-row upload and scrolling costs nothing. A saved recording is the same
 * texture with the ring head at 0, of which a time window is shown. Brightness,
 * contrast and both zooms are applied per pixel in the shader, so changing them
 * needs no re-analysis.
 */

const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_levels;
uniform sampler2D u_colormap;
uniform float u_columns;
uniform float u_head;
uniform float u_firstColumn;
uniform float u_visibleColumns;
uniform float u_bins;
uniform float u_nyquist;
uniform float u_minFrequency;
uniform float u_maxFrequency;
uniform float u_storedMinDb;
uniform float u_storedMaxDb;
uniform float u_floorDb;
uniform float u_rangeDb;
out vec4 outColor;
void main() {
  float frequency = mix(u_minFrequency, u_maxFrequency, v_uv.y);
  float binU = frequency / u_nyquist + 0.5 / u_bins;
  float column = floor(u_firstColumn + v_uv.x * u_visibleColumns);
  if (column < 0.0 || column >= u_columns) {
    outColor = vec4(0.0, 0.0, 0.016, 1.0);
    return;
  }
  float row = mod(u_head + column, u_columns);
  float stored = texture(u_levels, vec2(binU, (row + 0.5) / u_columns)).r;
  float db = mix(u_storedMinDb, u_storedMaxDb, stored);
  float level = clamp((db - u_floorDb) / u_rangeDb, 0.0, 1.0);
  outColor = texture(u_colormap, vec2(level * (255.0 / 256.0) + 0.5 / 256.0, 0.5));
}`;

export interface ViewSettings {
  /** Visible frequency window in Hz. */
  minFrequency: number;
  maxFrequency: number;
  nyquist: number;
  /** Loudness drawn as black; everything at or below it is dark. */
  floorDb: number;
  /** Loudness span from black to full colour. */
  rangeDb: number;
  /** Columns shown across the view, starting at `firstColumn` (may run past the data). */
  firstColumn: number;
  visibleColumns: number;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (shader === null) throw new Error("WebGL could not create a shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`Shader failed to compile: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

function link(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Shader program failed to link: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

function uniform(gl: WebGL2RenderingContext, program: WebGLProgram, name: string): WebGLUniformLocation {
  const location = gl.getUniformLocation(program, name);
  if (location === null) throw new Error(`Shader uniform ${name} not found`);
  return location;
}

function createTexture(gl: WebGL2RenderingContext, unit: number): WebGLTexture {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

export class WebGLSpectrogram {
  readonly maxTextureSize: number;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly levelsTexture: WebGLTexture;
  private readonly uniforms: Record<
    | "columns"
    | "head"
    | "firstColumn"
    | "visibleColumns"
    | "bins"
    | "nyquist"
    | "minFrequency"
    | "maxFrequency"
    | "floorDb"
    | "rangeDb",
    WebGLUniformLocation
  >;
  /** CPU copy of the texture, for reading values under the measuring cursor. */
  private levels: Uint8Array = new Uint8Array(0);
  private columns = 0;

  /** Time columns in the current texture (the ring size while live). */
  get columnCount(): number {
    return this.columns;
  }
  private bins = 0;
  private head = 0;

  constructor(private readonly canvas: HTMLCanvasElement, colormap: Uint8Array) {
    const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
    if (gl === null) throw new Error("This browser does not support WebGL2");
    this.gl = gl;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.program = link(gl);
    gl.useProgram(this.program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(this.program, "a_position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    createTexture(gl, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, colormap);
    this.levelsTexture = createTexture(gl, 0);

    gl.uniform1i(uniform(gl, this.program, "u_levels"), 0);
    gl.uniform1i(uniform(gl, this.program, "u_colormap"), 1);
    gl.uniform1f(uniform(gl, this.program, "u_storedMinDb"), STORED_MIN_DB);
    gl.uniform1f(uniform(gl, this.program, "u_storedMaxDb"), STORED_MAX_DB);
    this.uniforms = {
      columns: uniform(gl, this.program, "u_columns"),
      head: uniform(gl, this.program, "u_head"),
      firstColumn: uniform(gl, this.program, "u_firstColumn"),
      visibleColumns: uniform(gl, this.program, "u_visibleColumns"),
      bins: uniform(gl, this.program, "u_bins"),
      nyquist: uniform(gl, this.program, "u_nyquist"),
      minFrequency: uniform(gl, this.program, "u_minFrequency"),
      maxFrequency: uniform(gl, this.program, "u_maxFrequency"),
      floorDb: uniform(gl, this.program, "u_floorDb"),
      rangeDb: uniform(gl, this.program, "u_rangeDb"),
    };
  }

  /** Empty scrolling view of `columns` time slices (oldest on the left). */
  startLive(columns: number, bins: number): void {
    this.allocate(Math.min(columns, this.maxTextureSize), bins, null);
  }

  pushColumn(levels: Uint8Array): void {
    if (levels.length !== this.bins) throw new Error(`Column has ${levels.length} bins, view has ${this.bins}`);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.levelsTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, this.head, this.bins, 1, gl.RED, gl.UNSIGNED_BYTE, levels);
    this.levels.set(levels, this.head * this.bins);
    this.head = (this.head + 1) % this.columns;
  }

  showImage(image: SpectrogramImage): void {
    if (image.columns > this.maxTextureSize || image.bins > this.maxTextureSize) {
      throw new Error(`Image is ${image.columns} x ${image.bins}, GPU allows ${this.maxTextureSize}`);
    }
    this.allocate(image.columns, image.bins, image.levels);
  }

  /**
   * Stored level (0..255) at a column counted from the left of the data (oldest first while
   * live) and a frequency bin, or null when the column is outside the data.
   */
  levelAt(column: number, bin: number): number | null {
    if (!Number.isInteger(column) || !Number.isInteger(bin)) throw new Error("levelAt needs whole column and bin numbers");
    if (column < 0 || column >= this.columns || bin < 0 || bin >= this.bins) return null;
    const row = (this.head + column) % this.columns;
    return this.levels[row * this.bins + bin]!;
  }

  /** Resizes the drawing buffer to the canvas' on-screen size. */
  fitToDisplay(): void {
    const ratio = window.devicePixelRatio;
    const width = Math.round(this.canvas.clientWidth * ratio);
    const height = Math.round(this.canvas.clientHeight * ratio);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  draw(view: ViewSettings): void {
    if (this.columns === 0) throw new Error("Nothing to draw yet: call startLive or showImage first");
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.uniforms.columns, this.columns);
    gl.uniform1f(this.uniforms.head, this.head);
    gl.uniform1f(this.uniforms.firstColumn, view.firstColumn);
    gl.uniform1f(this.uniforms.visibleColumns, view.visibleColumns);
    gl.uniform1f(this.uniforms.bins, this.bins);
    gl.uniform1f(this.uniforms.nyquist, view.nyquist);
    gl.uniform1f(this.uniforms.minFrequency, view.minFrequency);
    gl.uniform1f(this.uniforms.maxFrequency, view.maxFrequency);
    gl.uniform1f(this.uniforms.floorDb, view.floorDb);
    gl.uniform1f(this.uniforms.rangeDb, view.rangeDb);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private allocate(columns: number, bins: number, levels: Uint8Array | null): void {
    if (columns <= 0 || bins <= 0) throw new Error(`Invalid spectrogram size ${columns}x${bins}`);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.levelsTexture);
    const data = levels ?? new Uint8Array(columns * bins);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, bins, columns, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    this.levels = data;
    this.columns = columns;
    this.bins = bins;
    this.head = 0;
  }
}
