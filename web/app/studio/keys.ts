// The key that signs an Android app, made here: this site never has it. Loaded when someone needs one.
import forge from "node-forge"
import nacl from "tweetnacl"
import { blake2b } from "blakejs"

const b64 = (bytes: Uint8Array) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s) }
const raw = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** A keystore as `pywui android keystore` makes it (PKCS #12, alias `upload`), and its password. */
export async function androidKey(title: string): Promise<{ store: Uint8Array; password: string }> {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))
  const secret = forge.pki.privateKeyFromAsn1(forge.asn1.fromDer(forge.util.createBuffer(der as unknown as ArrayBuffer))) as forge.pki.rsa.PrivateKey
  const cert = forge.pki.createCertificate()
  cert.publicKey = forge.pki.setRsaPublicKey(secret.n, secret.e)
  // positive, whatever the first byte
  cert.serialNumber = "01" + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("")
  cert.validity.notBefore = new Date(Date.now() - 86_400_000)
  // Google Play wants more than 25 years
  cert.validity.notAfter = new Date(Date.now() + 10_000 * 86_400_000)
  const name = [{ name: "commonName", value: title.replace(/[^\w .-]/g, "") || "app" }]
  cert.setSubject(name)
  cert.setIssuer(name)
  cert.sign(secret, forge.md.sha256.create())
  const password = b64(crypto.getRandomValues(new Uint8Array(18))).replace(/\+/g, "-").replace(/\//g, "_")
  const p12 = forge.pkcs12.toPkcs12Asn1(secret, [cert], password, { algorithm: "3des", friendlyName: "upload", generateLocalKeyId: true })
  return { store: Uint8Array.from(forge.asn1.toDer(p12).getBytes(), (c) => c.charCodeAt(0)), password }
}

/** A secret for a repository, that only GitHub can open (libsodium's sealed box). */
export function seal(text: string, publicKey: string): string {
  const to = raw(publicKey), mine = nacl.box.keyPair()
  const nonce = blake2b(new Uint8Array([...mine.publicKey, ...to]), undefined, 24)
  return b64(new Uint8Array([...mine.publicKey, ...nacl.box(new TextEncoder().encode(text), nonce, to, mine.secretKey)]))
}
export { b64 }
