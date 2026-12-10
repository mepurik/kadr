import { ModeA, ModeAA, ModeB, ModeBB, ModeC, ModeCA } from "anime4k-webgpu";

export const presets = { a: ModeA, aa: ModeAA, b: ModeB, bb: ModeBB, c: ModeC, ca: ModeCA };

const displayShader = `
@vertex fn vertex(@builtin(vertex_index) n: u32) -> @builtin(position) vec4f {
  let points = array<vec2f,3>(vec2f(-1,-1), vec2f(3,-1), vec2f(-1,3));
  return vec4f(points[n], 0, 1);
}
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;
@fragment fn fragment(@builtin(position) p: vec4f) -> @location(0) vec4f {
  return vec4f(textureSample(picture, linearSampler, p.xy / vec2f(textureDimensions(picture))).rgb, 1);
}`;

export async function renderVideo(video, canvas, mode, signal) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error("WebGPU недоступен.");
  signal.throwIfAborted();
  const device = await adapter.requestDevice();
  const context = canvas.getContext("webgpu");
  const width = video.videoWidth;
  const height = video.videoHeight;
  const view = video.getBoundingClientRect();
  try {
    signal.throwIfAborted();
    if (!context || !width || !height) throw new Error("Видео не готово.");
    const format = navigator.gpu.getPreferredCanvasFormat();
    const scale = Math.min(2, Math.max(1, view.width * devicePixelRatio / width));
    context.configure({ device, format, alphaMode: "opaque" });
    const input = device.createTexture({
      size: [width, height],
      format: "rgba16float",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.pushErrorScope("validation");
    const filters = new presets[mode]({
      device, inputTexture: input,
      nativeDimensions: { width, height },
      targetDimensions: { width: Math.round(width * scale), height: Math.round(height * scale) },
    });
    const output = filters.getOutputTexture();
    canvas.width = output.width;
    canvas.height = output.height;
    const shader = device.createShaderModule({ code: displayShader });
    const display = device.createRenderPipeline({
      layout: "auto",
      vertex: { module: shader, entryPoint: "vertex" },
      fragment: { module: shader, entryPoint: "fragment", targets: [{ format }] },
    });
    const textures = device.createBindGroup({
      layout: display.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: output.createView() },
        { binding: 1, resource: device.createSampler({ minFilter: "linear", magFilter: "linear" }) },
      ],
    });

    function draw() {
      if (device.queue.copyExternalImageToTexture === undefined) throw new Error("WebGPU не может читать кадры.");
      device.queue.copyExternalImageToTexture(
        { source: video }, { texture: input }, [width, height],
      );
      const encoder = device.createCommandEncoder();
      filters.pass(encoder);
      const pass = encoder.beginRenderPass({ colorAttachments: [{
        view: context.getCurrentTexture().createView(), loadOp: "clear", clearValue: [0, 0, 0, 1], storeOp: "store",
      }] });
      pass.setPipeline(display);
      pass.setBindGroup(0, textures);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
    }

    draw();
    const issue = await device.popErrorScope();
    if (issue) throw new Error(issue.message);
    signal.throwIfAborted();
    return { draw, close: () => { context.unconfigure(); device.destroy(); }, lost: device.lost };
  } catch (error) {
    context?.unconfigure();
    device.destroy();
    throw error;
  }
}
