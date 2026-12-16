export interface CellData {
    schema: string;
    boc: string;
    data: string;
}

export interface DecodeChoice<T = unknown> {
    label: string;
    root: string;
    args: (number | string)[];
    resolvedArgs?: number[];
    value?: T;
}
