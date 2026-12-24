// 全屏三角形上为每个像素计算视线，再以经纬度读取等距柱状全景图。
const vertex = `
attribute vec2 position;
varying vec2 screen;
void main() {
  screen = position;
  gl_Position = vec4(position, 0., 1.);
}`

const fragment = `
precision highp float;
varying vec2 screen;
uniform sampler2D panorama;
uniform vec2 scale;
uniform vec2 angles;
const float PI = 3.14159265359;
void main() {
  vec3 ray = normalize(vec3(screen * scale, 1.));
  float c = cos(angles.y), s = sin(angles.y);
  vec2 yz = mat2(c, -s, s, c) * ray.yz;
  float u = (atan(ray.x, yz.y) + angles.x) / (2. * PI) + 0.5;
  float v = 0.5 - asin(clamp(yz.x, -1., 1.)) / PI;
  gl_FragColor = texture2D(panorama, vec2(fract(u), v));
}`

function createSphere(canvas, image) {
  const gl = canvas.getContext('webgl', {
    alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true
  })
  if (!gl) throw new Error('WebGL')
  const program = gl.createProgram()
  const buffer = gl.createBuffer()
  const texture = gl.createTexture()
  function destroy() {
    gl.deleteTexture(texture)
    gl.deleteBuffer(buffer)
    gl.deleteProgram(program)
  }
  function attach(type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  try {
    attach(gl.VERTEX_SHADER, vertex)
    attach(gl.FRAGMENT_SHADER, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('shader')
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    if (image.width > limit) {
      const reduced = wx.createOffscreenCanvas({
        type: '2d', width: limit, height: Math.round(image.height * limit / image.width)
      })
      reduced.getContext('2d').drawImage(image, 0, 0, reduced.width, reduced.height)
      image = reduced
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image)
    if (gl.getError() !== gl.NO_ERROR) throw new Error('texture')
    const angles = gl.getUniformLocation(program, 'angles')
    const scale = gl.getUniformLocation(program, 'scale')
    return {
      destroy,
      draw(yaw, pitch, fov) {
        const half = Math.tan(fov / 2)
        gl.viewport(0, 0, canvas.width, canvas.height)
        gl.uniform2f(scale, half * canvas.width / canvas.height, half)
        gl.uniform2f(angles, yaw, pitch)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
    }
  } catch (err) {
    destroy()
    throw err
  }
}

module.exports = createSphere
