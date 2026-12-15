tolk 1.5

contract MlDsa44Verifier {
    incomingMessages: MlDsa44
}

struct Chunk<T> {
    data: bits1016
    next: Cell<T>
}

type Two<T> = Chunk<Chunk<T>>
type Four<T> = Chunk<Chunk<Chunk<Chunk<T>>>>
type Eight<T> = Four<Four<T>>
type Sixteen<T> = Eight<Eight<T>>

// 19 * 127 + 7 bytes
type Signature = Cell<Sixteen<Two<Chunk<bits56>>>>

// 10 * 127 + 42 bytes
type PublicKey = Cell<Eight<Two<bits336>>>

struct MlDsa44 {
    hash: uint256
    signature: Signature
    public_key: PublicKey
}

// F917 encodes MLDSA44_CHKSIGNU from https://github.com/ton-blockchain/ton/pull/2671
fun isMLDSA44SignatureValid(hash: uint256, signature: cell, publicKey: cell): bool
    asm "x{F917} s,"

fun MlDsa44.verify(self): bool {
    return isMLDSA44SignatureValid(self.hash, self.signature, self.public_key);
}

fun onInternalMessage(in: InMessage) {
    val msg = MlDsa44.fromSlice(in.body);
    assert (msg.verify()) throw 35;
}
