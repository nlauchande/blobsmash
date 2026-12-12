# Test fixtures

Encrypted PDFs, written by [pypdf](https://pypdf.readthedocs.io/) rather than
by the library under test, so decryption is checked against an independent
implementation. Each has two pages whose content draws the labels `E1` and
`E2`.

| File | Cipher | Password to open | Owner password |
| --- | --- | --- | --- |
| `rc4-128.pdf` | RC4, 128-bit | `secret` | `owner` |
| `aes-128.pdf` | AES, 128-bit | `secret` | `owner` |
| `aes-256.pdf` | AES, 256-bit | `secret` | `owner` |
| `restricted.pdf` | AES, 256-bit | none (opens freely) | `owner` |

`restricted.pdf` is the common "anyone can open, but editing is restricted"
kind: encrypted with an empty user password.
