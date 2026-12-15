tolk 1.5

contract MlDsa44Verifier {
    incomingMessages: MlDsa44
}

type SnakeData = cell

struct MlDsa44 {
    hash: uint256
    signature: SnakeData
    public_key: SnakeData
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
