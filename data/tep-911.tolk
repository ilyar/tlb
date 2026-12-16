tolk 1.5

contract BackupCommitments {
    incomingMessages: ReserveKeys
}

struct (0x5253564b) ReserveKeys {
    record: ReserveKeyRecord
}

struct (0x02) ReserveKeyRecord {
    network_global_id: int32
    wallet: address
    ml_dsa: MlDsa44Commitment
    slh_dsa: Cell<SlhDsaSha2_192sCommitment>
}

struct (0x01) MlDsa44Commitment {
    public_key_hash: bits512
}

struct (0x02) SlhDsaSha2_192sCommitment {
    public_key_hash: bits512
}

fun onInternalMessage() {}
