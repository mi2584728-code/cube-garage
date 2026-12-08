// =============================================================================
//  GARAGE - a Computer Graphics project in raw WebGL.
//
//  The file in order:
//    1. the canvas and the WebGL context
//    2. the two shaders
//    3. the square (two triangles) and the cube built from six squares
//    4. the matrix helpers
//    5. drawing one cube
//    6. the garage: every part placed by its parent's matrix
//    7. the camera
//    8. the buttons
//    9. the draw loop
// =============================================================================


// -----------------------------------------------------------------------------
// 1) THE CANVAS
// -----------------------------------------------------------------------------
const canvas = document.getElementById("gl");
const gl = canvas.getContext("webgl");

// The canvas is sized by CSS, so the drawing buffer has to match that box, or
// the picture comes out stretched. This runs before every frame, so it also
// works when the phone turns or the window is resized.
function resizeCanvas() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return;
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
  gl.viewport(0, 0, width, height);
}


// -----------------------------------------------------------------------------
// 2) THE SHADERS
//
//        gl_Position = projection * view * model * position
//
//    uModel is different for every part of the garage. It is the matrix the
//    chain in section 6 builds. uCamera is projection * view, the same for the
//    whole frame.
// -----------------------------------------------------------------------------
const vertexSource = `
  attribute vec3 aPosition;
  attribute vec3 aNormal;

  uniform mat4 uModel;      // this part's place in the world
  uniform mat4 uCamera;     // projection * view

  varying vec3 vNormal;

  void main() {
    vNormal = mat3(uModel) * aNormal;
    gl_Position = uCamera * uModel * vec4(aPosition, 1.0);
  }`;

const fragmentSource = `
  precision mediump float;

  varying vec3 vNormal;
  uniform vec3 uColor;

  void main() {
    vec3 light = normalize(vec3(0.4, 0.9, 0.7));
    float shade = 0.4 + 0.6 * max(dot(normalize(vNormal), light), 0.0);
    gl_FragColor = vec4(uColor * shade, 1.0);
  }`;

// Compile one shader, and stop with the real message if it is broken.
function compileShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

// Link the two shaders into one program and switch it on.
const program = gl.createProgram();
gl.attachShader(program, compileShader(gl.VERTEX_SHADER, vertexSource));
gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, fragmentSource));
gl.linkProgram(program);
gl.useProgram(program);

// The addresses of the inputs the program reads.
const aPosition = gl.getAttribLocation(program, "aPosition");
const aNormal = gl.getAttribLocation(program, "aNormal");
const uModel = gl.getUniformLocation(program, "uModel");
const uCamera = gl.getUniformLocation(program, "uCamera");
const uColor = gl.getUniformLocation(program, "uColor");


// -----------------------------------------------------------------------------
// 3) THE SQUARE AND THE CUBE
//
//    A square is two triangles, 0-1-2 and 0-2-3. A cube is six squares, one per
//    face, and each face stores its normal and the four corners of its square.
// -----------------------------------------------------------------------------
const faces = [
  [[0, 0, 1],  [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]]],   // front
  [[0, 0, -1], [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]]], // back
  [[1, 0, 0],  [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]]],     // right
  [[-1, 0, 0], [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]]], // left
  [[0, 1, 0],  [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]]],     // top
  [[0, -1, 0], [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]]], // bottom
];

// Six numbers per vertex: the position, then the normal of its face.
const data = [];
for (const [normal, [a, b, c, d]] of faces) {
  for (const corner of [a, b, c, a, c, d]) {      // the square as two triangles
    data.push(corner[0], corner[1], corner[2], normal[0], normal[1], normal[2]);
  }
}

// Upload the cube to the GPU once. Every part of the garage reuses it.
const cubeBuffer = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuffer);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);

// Tell the GPU how to read one vertex: position first, normal after it.
const stride = 6 * 4;
gl.enableVertexAttribArray(aPosition);
gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, stride, 0);
gl.enableVertexAttribArray(aNormal);
gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, stride, 3 * 4);


// -----------------------------------------------------------------------------
// 4) THE MATRIX HELPERS
//
//    A matrix is 16 numbers, stored column by column (the order WebGL reads).
//    multiply(a, b) means: apply b first, then a.
// -----------------------------------------------------------------------------
function translate(x, y, z) {
  return [1, 0, 0, 0,   0, 1, 0, 0,   0, 0, 1, 0,   x, y, z, 1];
}

function scale(x, y, z) {
  return [x, 0, 0, 0,   0, y, 0, 0,   0, 0, z, 0,   0, 0, 0, 1];
}

function rotateX(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0, 0,   0, c, s, 0,   0, -s, c, 0,   0, 0, 0, 1];
}

function rotateY(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, 0, -s, 0,   0, 1, 0, 0,   s, 0, c, 0,   0, 0, 0, 1];
}

function multiply(a, b) {
  const out = [];
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      out[column * 4 + row] =
        a[row] * b[column * 4] + a[4 + row] * b[column * 4 + 1] +
        a[8 + row] * b[column * 4 + 2] + a[12 + row] * b[column * 4 + 3];
    }
  }
  return out;
}

// Keep a value between two limits, so the car stays on the lift and the gate
// stops when it is fully open or fully shut.
function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// The perspective projection: far things look smaller.
function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2);
  const range = 1 / (near - far);
  return [f / aspect, 0, 0, 0,   0, f, 0, 0,
          0, 0, (far + near) * range, -1,   0, 0, 2 * far * near * range, 0];
}


// -----------------------------------------------------------------------------
// 5) DRAW ONE CUBE
//
//    The part is the cube, scaled to its size, then placed by the model matrix
//    the chain built. The scale is written second, so it happens first.
// -----------------------------------------------------------------------------
function drawCube(model, width, height, depth, color) {
  gl.uniformMatrix4fv(uModel, false, multiply(model, scale(width, height, depth)));
  gl.uniform3fv(uColor, color);
  gl.drawArrays(gl.TRIANGLES, 0, 36);
}


// -----------------------------------------------------------------------------
// 6) THE GARAGE          <-- this is the part to understand
//
//    pose holds one value per moving part. The buttons change them.
//
//    Every part does the same three things:
//        1. start from its parent's matrix
//        2. translate to where it sits
//        3. multiply by its own rotation, if it has one
//    The car starts from the lift, so raising the lift raises the car with it.
//    That is the whole idea of the project.
// -----------------------------------------------------------------------------
const pose = { gate: 0, car: 0, lift: 0 };

const COLORS = {
  floor: [0.62, 0.65, 0.72],
  wall: [0.45, 0.5, 0.62],
  lift: [0.95, 0.75, 0.3],
  car: [0.85, 0.3, 0.3],
  wheel: [0.14, 0.15, 0.19],
  gate: [0.4, 0.8, 0.9],
};

function drawGarage() {
  // The ground: the first matrix in the chain, everything stands on it.
  const ground = translate(0, 0, 0);
  drawCube(ground, 9, 0.2, 9, COLORS.floor);

  // The columns: the ground's matrix, then a move to each corner.
  for (const x of [-4.2, 4.2]) {
    for (const z of [-4.3, -0.7]) {
      drawCube(multiply(ground, translate(x, 1.45, z)), 0.4, 2.9, 0.4, COLORS.wall);
    }
  }

  // The upper deck: the ground's matrix, moved up on top of the columns.
  drawCube(multiply(ground, translate(0, 2.9, -2.5)), 9, 0.2, 4, COLORS.floor);

  // The lift: the ground's matrix, then the height of the platform.
  const lift = multiply(ground, translate(0, 0.3 + clamp(pose.lift, 0, 2.4), 2.2));
  drawCube(lift, 2.8, 0.16, 3.6, COLORS.lift);

  // The car starts from the LIFT's matrix, not from the ground's, so when the
  // lift goes up the car goes up with it. Same idea as the robot's elbow.
  const car = multiply(lift, translate(0, 0.45, clamp(pose.car, -0.6, 0.6)));
  drawCube(car, 1.7, 0.5, 2.6, COLORS.car);                                            // body
  drawCube(multiply(car, translate(0, 0.42, -0.1)), 1.3, 0.34, 1.2, COLORS.car);       // roof
  for (const x of [-0.8, 0.8]) {
    for (const z of [-0.85, 0.85]) {
      drawCube(multiply(car, translate(x, -0.14, z)), 0.22, 0.34, 0.34, COLORS.wheel);
    }
  }

  // The gate: a hinge standing on the ground, then its own rotation around it.
  const hinge = multiply(ground, translate(-4.2, 0.6, 3.9));
  const gate = multiply(hinge, rotateY(clamp(pose.gate, 0, Math.PI / 2)));
  drawCube(multiply(gate, translate(1.6, 0, 0)), 3.2, 1.2, 0.16, COLORS.gate);
}


// -----------------------------------------------------------------------------
// 7) THE CAMERA
//
//    A fixed camera in front of the garage and a little above it, so both
//    floors are visible.
// -----------------------------------------------------------------------------
function cameraMatrix() {
  const aspect = canvas.width / canvas.height;
  // A tall phone screen would cut the wide garage, so the picture steps back.
  const zoom = Math.min(1, Math.sqrt(aspect));
  return multiply(perspective(Math.PI / 4, aspect, 0.1, 100),
                  multiply(scale(zoom, zoom, 1),
                           multiply(translate(0, -0.64, -15.28),
                                    multiply(rotateX(0.404), rotateY(-0.380)))));
}


// -----------------------------------------------------------------------------
// 8) THE BUTTONS
//
//    Each button carries the name of the value it changes and the direction.
//    One press is one small step.
// -----------------------------------------------------------------------------
const STEPS = { gate: 0.26, car: 0.35, lift: 0.7 };

document.querySelectorAll("button[data-joint]").forEach(function (button) {
  button.addEventListener("click", function () {
    const joint = button.dataset.joint;
    pose[joint] += Number(button.dataset.dir) * STEPS[joint];
  });
});

// Reset puts every moving part back to where it starts.
document.getElementById("reset").addEventListener("click", function () {
  for (const joint in pose) pose[joint] = 0;
});


// -----------------------------------------------------------------------------
// 9) THE DRAW LOOP
// -----------------------------------------------------------------------------
gl.enable(gl.DEPTH_TEST);
gl.clearColor(0.07, 0.08, 0.11, 1);

function drawFrame() {
  resizeCanvas();
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.uniformMatrix4fv(uCamera, false, cameraMatrix());
  drawGarage();
  requestAnimationFrame(drawFrame);
}

requestAnimationFrame(drawFrame);
