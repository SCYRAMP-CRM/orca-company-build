// Where the neural voice (Phonon 31m, English) comes from, pinned by version, commit and SHA-256.
// Nothing here is in package.json: the runtime is phonon-tts 0.8.5 (MIT OR Apache-2.0) as the npm
// registry publishes it, the weights are gradium/phonon-31m-en (Apache-2.0), the voices
// gradium/phonon-voices (Apache-2.0). Every byte is checked against these hashes before use.

export type PinnedFile = { url: string; sha256: string; size: number }

const RUNTIME_BASE = 'https://cdn.jsdelivr.net/npm/phonon-tts@0.8.5/'
const MODEL_BASE =
  'https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/'
const VOICES_BASE =
  'https://huggingface.co/gradium/phonon-voices/resolve/bedb08b99d9e5470eb17fc0005b0049c7e54f748/voices/'

const runtime = (path: string, size: number, sha256: string): [string, PinnedFile] => [
  path,
  { url: `${RUNTIME_BASE}${path}`, size, sha256 }
]

/** The ES modules of the runtime, by their path inside the package. */
export const PHONON_RUNTIME_MODULES: ReadonlyMap<string, PinnedFile> = new Map([
  runtime('index.js', 13857, 'c10070adeff5883037aab6b21baf2cfb274af89c2d74bf0fa182523af8995bee'),
  runtime('client.js', 4946, '11effb4d55c3640acb9ee05d9462f36c468a0f834fdce104aa68056448af1460'),
  runtime('hub.js', 5694, 'eb500b1096901747d3fd57d2ebd687b4ea22a1432eeb73c4db655964ec8fcdfe'),
  runtime('fetch.js', 4622, 'fe28ae73b476a1b014098843335141efad3a943c98939a72d2d907ee4596582c'),
  runtime('wav.js', 1519, 'ffe180a940387cf3e5259e68b0a052934b9860034d2f9c82527c986e132d9ce1'),
  runtime('stt.js', 6617, '89ecdeb52411b3b630aa70b0952adde77c347692a6ca81868378d266d6b57571'),
  runtime('worker.js', 20781, 'cb075b75c5242a455f46390a77ac82c4429278ba1f2f1b5c6501f42f371d7a05'),
  runtime('device.js', 3251, 'db390629ec99f1ac53c4fa03a69f687adb11e0c4c53373184387f331e3b4ec38'),
  runtime('threads.js', 1664, '19782737d03b71e028b7924d80cd5d14820f23e28ca352e65975c1a0dfccea0f'),
  runtime('simd.js', 894, '002ae86d173038fe83449b623510c2e697f3837e3a9f39c2c7445525efd9fb3b'),
  runtime(
    'gpu/engine.js',
    18455,
    '1560b9112ff420168dd86e4019b08aab38e6583d4cd26c15f32ceb085d65419c'
  ),
  runtime('gpu/lm.js', 8782, '7fddcd2b848c963161c8e62c0dd88f912d3377b1c1190947f19811c0b9570145'),
  runtime('gpu/codec.js', 8873, '9d8a060cf9dc4d7830d064bbfad063a2d30f73cd00023a909b16a1eb492cef6f'),
  runtime(
    'gpu/kernels.js',
    48371,
    'cd2b5c534fb84021ac4e7567782ee64619de3feb1c0a40b815b7fb01740d0e49'
  ),
  runtime(
    'gpu/dispatch.js',
    4609,
    '40eb25be815281defcd79e57e25379d382f8cf7df971578dd9dae6f86605a2c4'
  ),
  runtime(
    'gpu/weights.js',
    11577,
    '4d43f102d7650ec5bcffcd0887b714c5461b7f8c547b2e9e77d3e4461fdbf7a6'
  ),
  runtime('gpu/gguf.js', 4048, 'bd3f277d0357c0b7ba1e16edae38a5d6fba43980293ef1ae0e2986160046f126'),
  runtime(
    'gpu/support.js',
    5751,
    '411844132da76bfb9b3418b1b8513b2bca484e1a803dcb4ca47a1fc6483f2840'
  ),
  runtime(
    'wasm/phonon_tts.js',
    38107,
    '6fa750bb992a176b563dd3bb5e99ce23cc7f678f55fc9d34ca8ea7beba8f8367'
  )
])

/** Single-threaded builds: with Relaxed SIMD (Chromium) and without (Safari, older browsers). */
export const PHONON_WASM = {
  relaxedSimd: {
    url: `${RUNTIME_BASE}wasm/phonon_tts_simd_bg.wasm`,
    size: 5_178_898,
    sha256: 'f5c13967abd4802b4939fcec587273d158a1ee54aeb87e89edbfc0389f0e1a80'
  },
  simd: {
    url: `${RUNTIME_BASE}wasm/phonon_tts_bg.wasm`,
    size: 5_198_157,
    sha256: 'a53ba77b7158af07ce857d27b77f009f2a83d819ce50594c957a214a7aa33000'
  }
} as const satisfies Record<string, PinnedFile>

export const PHONON_MODEL = {
  weights: {
    url: `${MODEL_BASE}model.q8.gguf`,
    size: 64_512_352,
    sha256: 'a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae'
  },
  tokenizer: {
    url: `${MODEL_BASE}tokenizer.json`,
    size: 277_967,
    sha256: '691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936'
  },
  config: {
    url: `${MODEL_BASE}config.json`,
    size: 4_634,
    sha256: 'b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85'
  }
} as const satisfies Record<string, PinnedFile>

export type PhononVoicePin = { id: string; label: string; lang: string; file: PinnedFile }

const voice = (
  id: string,
  label: string,
  lang: string,
  url: string,
  sha256: string
): PhononVoicePin => ({ id, label, lang, file: { url, size: 256_136, sha256 } })

/** A short list of the catalog's English voices; the first is the default. */
export const PHONON_VOICES: readonly PhononVoicePin[] = [
  voice(
    'phonon:default',
    'Phonon (default)',
    'en-US',
    `${MODEL_BASE}default-voice.safetensors`,
    'dc537478eaadc1a5257fcda2e3501ab81e14c111a5d95a5838f350db2afd0f1a'
  ),
  voice(
    'phonon:hadley',
    'Hadley',
    'en-US',
    `${VOICES_BASE}bXwrkHhURL1VFJdG.safetensors`,
    'a879938aa9a2df0a8220bdadef88137929f71e887bd91e7db205bd5fa11661d2'
  ),
  voice(
    'phonon:harper',
    'Harper',
    'en-US',
    `${VOICES_BASE}4SZHfMpw-p46Ywgs.safetensors`,
    '6b3da6e2d796a20c51af892c482bd6509fb88267a221aff83c870843dee2a123'
  ),
  voice(
    'phonon:preston',
    'Preston',
    'en-US',
    `${VOICES_BASE}qIxlZ7Ei8KvWlyQH.safetensors`,
    '6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1'
  ),
  voice(
    'phonon:miles',
    'Miles',
    'en-US',
    `${VOICES_BASE}d9XCyhjo4JhkHF1d.safetensors`,
    'eab20e4f159b48cfbc01b1885804e24f681f80e7a64f909182763a4e3361bee8'
  ),
  voice(
    'phonon:maeve',
    'Maeve',
    'en-GB',
    `${VOICES_BASE}6PWnV0Nq4wu7RVBT.safetensors`,
    '56494ee67d533ad227ff0dfd0b1c13ff5aa91f1ad6e596e66c2986ba3005e844'
  ),
  voice(
    'phonon:edwin',
    'Edwin',
    'en-GB',
    `${VOICES_BASE}zUCxzrOrugTSis03.safetensors`,
    'ff1d0735b8b45710462b1d1f846da040f970c6eb62c7c2f36dbfb8e5bde74f1e'
  )
]
