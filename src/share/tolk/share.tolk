tolk 1.5

contract Share {
    storage: Share
}

struct (0b01) Schema_tlb {
    data: string
}

struct (0b10) Schema_abi {
    data: string
}

struct (0b11) Schema_tolk {
    data: string
}

type Schema = Schema_tlb | Schema_abi | Schema_tolk

struct (0b01) Data {
    data: string
}

struct (0b01) Boc_cell {
    data: cell
}

struct (0b10) Boc_hex {
    data: string
}

type Boc = Boc_cell | Boc_hex

struct (0b00) Payload_none {}

struct (0b01) Payload_boc {
    value: Boc
}

struct (0b10) Payload_data {
    value: Data
}

type Payload = Payload_none | Payload_boc | Payload_data

struct (0x01) Share {
    schema: Schema
    payload: Payload
}

// The empty handler lets Tolk generate the ABI
fun onInternalMessage() {}
