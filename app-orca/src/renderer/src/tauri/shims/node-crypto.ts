import { sha1 } from '@noble/hashes/legacy'
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils'

type DigestEncoding = 'hex' | 'base64'

interface HashLike {
  update(data: string | Uint8Array): HashLike
  digest(): Uint8Array
  digest(encoding: DigestEncoding): string
}

function toBytes(data: string | Uint8Array): Uint8Array {
  return typeof data === 'string' ? utf8ToBytes(data) : data
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const merged = new Uint8Array(totalLength)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }
  return merged
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function hashBytes(algorithm: string, input: Uint8Array): Uint8Array {
  const normalized = algorithm.toLowerCase()
  if (normalized === 'sha256') return sha256(input)
  if (normalized === 'sha1') return sha1(input)
  throw new Error(`Unsupported hash algorithm in browser shim: ${algorithm}`)
}

export function createHash(algorithm: string): HashLike {
  const chunks: Uint8Array[] = []

  const instance: HashLike = {
    update(data: string | Uint8Array): HashLike {
      chunks.push(toBytes(data))
      return instance
    },
    digest(encoding?: DigestEncoding): any {
      const result = hashBytes(algorithm, concatChunks(chunks))
      if (encoding === 'hex') return bytesToHex(result)
      if (encoding === 'base64') return toBase64(result)
      return result
    }
  }

  return instance
}

export function randomUUID(): string {
  return globalThis.crypto.randomUUID()
}
