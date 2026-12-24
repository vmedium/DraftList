/* Draft List - zip files, for asset packs
 *
 * An asset pack is an ordinary .zip, so it can be made and opened with
 * anything. This writes and reads them in the page, with no library:
 *
 *   DL.zip.make([{ name, bytes }])  -> Blob          (files stored as they
 *                                                      are: pictures are
 *                                                      already compressed)
 *   DL.zip.read(arrayBuffer)        -> Promise<[{ name, bytes }]>
 *
 * Reading handles the two ways zip tools store a file: as it is, or
 * deflated (what Finder and Windows produce), using the browser's own
 * decompressor. Very large (zip64) and encrypted archives are not supported.
 */
(function () {
  'use strict';
  var DL = window.DL;

  var table = null;
  function crc32(bytes) {
    if (!table) {
      table = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function make(files) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    var now = new Date();
    var time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = f.bytes, crc = crc32(data);
      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);        // version needed
      local.setUint16(6, 0x0800, true);    // names are UTF-8
      local.setUint16(8, 0, true);         // stored
      local.setUint16(10, time, true);
      local.setUint16(12, date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), name, data);

      var cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true);
      cen.setUint16(4, 20, true);
      cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true);
      cen.setUint16(12, time, true);
      cen.setUint16(14, date, true);
      cen.setUint32(16, crc, true);
      cen.setUint32(20, data.length, true);
      cen.setUint32(24, data.length, true);
      cen.setUint16(28, name.length, true);
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var cenSize = 0;
    central.forEach(function (p) { cenSize += p.length; });
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cenSize, true);
    end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
  }

  function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('This browser cannot open compressed zip files. Try a current Chrome, Safari, Edge or Firefox.'));
    }
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  function read(buffer) {
    var u8 = new Uint8Array(buffer), dv = new DataView(buffer);
    // The directory is at the end; find its marker.
    var e = -1;
    for (var i = u8.length - 22; i >= 0 && i >= u8.length - 22 - 65535; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    }
    if (e < 0) return Promise.reject(new Error('That file is not a zip.'));
    var count = dv.getUint16(e + 10, true), p = dv.getUint32(e + 16, true);
    if (p === 0xffffffff) return Promise.reject(new Error('That zip is too large for this importer.'));
    var dec = new TextDecoder(), jobs = [];
    for (var n = 0; n < count; n++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true), flags = dv.getUint16(p + 8, true);
      var csize = dv.getUint32(p + 20, true);
      var nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      var local = dv.getUint32(p + 42, true);
      var name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (/\/$/.test(name)) continue;        // a folder entry
      if (flags & 1) return Promise.reject(new Error('That zip is password protected.'));
      var start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      var data = u8.subarray(start, start + csize);
      (function (name, method, data) {
        if (method === 0) jobs.push(Promise.resolve({ name: name, bytes: new Uint8Array(data) }));
        else if (method === 8) jobs.push(inflate(data).then(function (b) { return { name: name, bytes: b }; }));
        // any other method: skipped
      })(name, method, data);
    }
    return Promise.all(jobs);
  }

  DL.zip = { make: make, read: read, crc32: crc32 };
})();
