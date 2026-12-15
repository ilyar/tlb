tolk 1.5

contract MlDsa44Verifier {
    incomingMessages: MlDsa44
}

// The editor reads byte counts from alias names
type SnakeBytes2420 = cell
type SnakeBytes1312 = cell

struct MlDsa44 {
    hash: uint256
    signature: SnakeBytes2420
    public_key: SnakeBytes1312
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
