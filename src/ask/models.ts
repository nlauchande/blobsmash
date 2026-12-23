/**
 * The models this page knows: which file, from where, and what every part of
 * it must hash to. The weights are not in this repository. A site owner can
 * fetch them with tools/fetch-model.mjs, and anyone can pick the file from
 * their own disk. Evaluated in tests/ask-eval/.
 */

/** 90 MiB: under GitHub Pages' limit of 100 MB for one file. */
export const PART_BYTES = 94_371_840;

export interface ModelInfo {
  id: string;
  name: string;
  /** One line for the person choosing. */
  note: string;
  /** Where it was published, and the exact version. */
  repo: string;
  revision: string;
  file: string;
  bytes: number;
  licence: string;
  /** Its text, from the publisher, kept beside the files. */
  licenceUrl: string;
  /** SHA-256 of each part of PART_BYTES bytes, in order. */
  sha256: string[];
}

export const MODELS: ModelInfo[] = [
  {
    id: 'qwen3.5-0.8b',
    name: 'Qwen3.5 0.8B',
    note: 'Read 68 of our 126 test questions correctly.',
    repo: 'unsloth/Qwen3.5-0.8B-GGUF',
    revision: '6ab461498e2023f6e3c1baea90a8f0fe38ab64d0',
    file: 'Qwen3.5-0.8B-Q4_K_M.gguf',
    bytes: 532_517_120,
    licence: 'Apache-2.0',
    licenceUrl: 'https://huggingface.co/Qwen/Qwen3.5-0.8B/resolve/2fc06364715b967f1860aea9cf38778875588b17/LICENSE',
    sha256: [
      'ed5331863ccdf9c8db5e578e0e5380005128470d544c19ea8ea8817f66d0533b',
      '111335fe3a45ca934e535fcc1b96379c85fa9d84138342454727648d1f1f0b80',
      'f843e754084c4c018dbb56c21614b2f06eedda0aef17c3b3b951a5d8d68fc965',
      'edcea1b4a264c18936294892ab520842028843f90247dd0f026f65705d06690e',
      '6537942816f451b5338c8c8c1e5141400a6d0174b20f88ce4b1559f24ff11e6a',
      '918b7e8a98de8cbc59d484474d4789ec8c3f9daa5e196e34e3e97190a9f94587',
    ],
  },
  {
    id: 'qwen2.5-coder-1.5b',
    name: 'Qwen2.5-Coder 1.5B',
    note: 'Read 92 of our 126 test questions correctly. Twice the download.',
    repo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
    revision: 'f86cb2c1fa58255f8052cc32aeede1b7482d4361',
    file: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
    bytes: 1_117_320_768,
    licence: 'Apache-2.0',
    licenceUrl: 'https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/f86cb2c1fa58255f8052cc32aeede1b7482d4361/LICENSE',
    sha256: [
      'd12bd61e29765259c64bafea74790eed4e889b43b21b486d15a35e9f5a44b388',
      '7425c56a2505aa3acddf5c8cf9b407c921aca0b17fce7522e5b0be94ce0800db',
      '17ec1a57c88b7dbb101157be6eacde37c4032e91d94dc54744cae15e3fde2507',
      '53981d02c2ceae757375258ad70247c1807ee7d573c11aaf074707098b5fcf75',
      '82daf22915fca68abf76f160304f2c1319ac537db528e2ad5067c5ee59fa3bfc',
      '6aba785f50030c4368acbd063aaf40e5a1e36803b5842ac3c5b516ed5656a3e7',
      '30923995ed690b679e0dac202813664550985028653a9ab72eb742b04238311d',
      '8f019cf550dbffda93341c6682e57d2e6b789327fb80be1065c6e7450568a044',
      '83cbd8c81eb075f9455aae3f34e223bf55aa74aaa4eb525c8d62adcfcb85e6f6',
      'eb750cd6449617c874dbea0c24626c3d939a267ec95877093cf2d5676858ce85',
      'f2133b803c99a34f67faeb6f4630b81c3c3968fa83744e07f5967eca2b93c952',
      'a1c39f8b3ad46167d4da2e23d6fe631ba9f3351d3ce0ba046367137b1161d07c',
    ],
  },
];
