// The parts of three.js (MIT) the viewer uses. scripts/scene-build.mjs bundles them as three.js, beside viewer.js.
export { ACESFilmicToneMapping, AgXToneMapping, AnimationMixer, Box3, ClampToEdgeWrapping, Color, DataTexture, DataUtils, DirectionalLight, DoubleSide, EquirectangularReflectionMapping, FloatType, FogExp2, FrontSide, Group, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, MirroredRepeatWrapping, NearestFilter, NoBlending, NoColorSpace, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Quaternion, Raycaster, RepeatWrapping, RGBAFormat, Scene, ShaderChunk, ShaderMaterial, SpotLight, SRGBColorSpace, Texture, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget } from "three";
export { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
export { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
// Starts WebAssembly as soon as it's loaded, so only for a file that needs it.
export const meshopt = async () => (await import("three/examples/jsm/libs/meshopt_decoder.module.js")).MeshoptDecoder;
