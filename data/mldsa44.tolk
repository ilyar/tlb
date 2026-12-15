tolk 1.5

contract MlDsa44Verifier {
    incomingMessages: MlDsa44
}

// The playground reads the byte length from each alias. TVM checks it during verification.
type SnakeBytes2420 = cell
type SnakeBytes1312 = cell

struct MlDsa44 {
    hash: uint256
    signature: SnakeBytes2420
    public_key: SnakeBytes1312
}

// MLDSA44_CHKSIGNU from TON PR #2671 requires a TVM with opcode F917.
fun isMLDSA44SignatureValid(hash: uint256, signature: cell, publicKey: cell): bool
    asm "x{F917} s,"

fun MlDsa44.verify(self): bool {
    return isMLDSA44SignatureValid(self.hash, self.signature, self.public_key);
}

fun onInternalMessage(in: InMessage) {
    val msg = MlDsa44.fromSlice(in.body);
    assert (msg.verify()) throw 35;
}
