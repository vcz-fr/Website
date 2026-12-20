// Just enough ZIP for PDF Recombine: reads stored and deflated entries, writes stored ones (PDFs are compressed
// already). No ZIP64, which the 100MB upload limit never needs, and no encrypted entries.
const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const END_SIG = 0x06054b50;
const UTF8_FLAG = 0x0800;

// Lists the entries of an archive from its central directory, without reading their contents
export async function readZip(blob) {
    // The end record is the last 22 bytes, followed by a comment of up to 64KiB
    const tailSize = Math.min(blob.size, 22 + 0xffff);
    const tail = new DataView(await blob.slice(blob.size - tailSize).arrayBuffer());
    let end = -1;
    for (let i = tailSize - 22; i >= 0; i--) {
        if (tail.getUint32(i, true) === END_SIG) { end = i; break; }
    }
    if (end < 0) throw new Error('Not a ZIP archive');

    const count = tail.getUint16(end + 10, true);
    const directorySize = tail.getUint32(end + 12, true);
    const directoryOffset = tail.getUint32(end + 16, true);
    if (count === 0xffff || directoryOffset === 0xffffffff) throw new Error('ZIP64 archives are not supported');

    const dir = new DataView(await blob.slice(directoryOffset, directoryOffset + directorySize).arrayBuffer());
    // Names without the UTF-8 flag are nominally CP437; decoding them as UTF-8 only garbles non-ASCII names
    const decoder = new TextDecoder();
    const entries = [];
    for (let p = 0, i = 0; i < count; i++) {
        if (dir.getUint32(p, true) !== CENTRAL_SIG) throw new Error('Corrupted ZIP archive');
        const nameLength = dir.getUint16(p + 28, true);
        const name = decoder.decode(new Uint8Array(dir.buffer, p + 46, nameLength));
        entries.push({
            name,
            dir: name.endsWith('/'),
            encrypted: (dir.getUint16(p + 8, true) & 1) === 1,
            method: dir.getUint16(p + 10, true),
            compressedSize: dir.getUint32(p + 20, true),
            localOffset: dir.getUint32(p + 42, true),
            archive: blob
        });
        p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    }
    return entries;
}

// An entry's contents, decompressed as they are read
export async function readEntry({ archive, localOffset, compressedSize, method }) {
    const header = new DataView(await archive.slice(localOffset, localOffset + 30).arrayBuffer());
    if (header.getUint32(0, true) !== LOCAL_SIG) throw new Error('Corrupted ZIP archive');
    // The local header's name and extra field may differ in length from the central directory's
    const start = localOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const data = archive.slice(start, start + compressedSize);
    if (method === 0) return data;
    if (method === 8) return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    throw new Error(`Unsupported ZIP compression method ${method}`);
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
});

function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

// files: [{ name, data: Uint8Array }]
export function createZip(files) {
    const encoder = new TextEncoder();
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    const records = [], directory = [];
    let offset = 0;
    for (const { name, data } of files) {
        const nameBytes = encoder.encode(name);
        const crc = crc32(data);

        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, LOCAL_SIG, true);
        local.setUint16(4, 20, true); // version needed: 2.0
        local.setUint16(6, UTF8_FLAG, true);
        local.setUint16(10, dosTime, true);
        local.setUint16(12, dosDate, true);
        local.setUint32(14, crc, true);
        local.setUint32(18, data.length, true);
        local.setUint32(22, data.length, true);
        local.setUint16(26, nameBytes.length, true);
        records.push(local, nameBytes, data);

        const central = new DataView(new ArrayBuffer(46));
        central.setUint32(0, CENTRAL_SIG, true);
        central.setUint16(4, 20, true);
        central.setUint16(6, 20, true);
        central.setUint16(8, UTF8_FLAG, true);
        central.setUint16(12, dosTime, true);
        central.setUint16(14, dosDate, true);
        central.setUint32(16, crc, true);
        central.setUint32(20, data.length, true);
        central.setUint32(24, data.length, true);
        central.setUint16(28, nameBytes.length, true);
        central.setUint32(42, offset, true);
        directory.push(central, nameBytes);

        offset += 30 + nameBytes.length + data.length;
    }

    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, END_SIG, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directory.reduce((size, part) => size + part.byteLength, 0), true);
    end.setUint32(16, offset, true);

    return new Blob([...records, ...directory, end], { type: 'application/zip' });
}
