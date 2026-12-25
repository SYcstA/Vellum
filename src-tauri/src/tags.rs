//! Title, artist and picture from inside a song: ID3v2 (MP3), MP4, FLAC, Ogg Vorbis and
//! Opus. Every file is treated as hostile: nothing it says about sizes is believed, and
//! a file that makes no sense simply has no tags.

use std::io::{Cursor, Read, Seek, SeekFrom};

/// A larger picture counts as none.
pub const MAX_PICTURE: u64 = 16 << 20;
/// Of a picture and what stands before it, when it only matters whether there is one.
const HEAD: u64 = 4096;
const MAX_TEXT: u64 = 4096;
const MAX_CHARS: usize = 200;
/// Per file. An honest one needs some 30 reads; a picture in Ogg comes in thousands.
const MAX_READS: u32 = 6000;
/// Per file; a picture in Ogg is a third larger than itself.
const MAX_BYTES: u64 = 40 << 20;

#[derive(Debug, Default, PartialEq)]
pub struct Tags {
    pub title: Option<String>,
    pub artist: Option<String>,
    /// JPEG, PNG or WebP; only its beginning unless the whole was asked for.
    pub picture: Option<Vec<u8>>,
    /// `picture` is marked as the front cover, so no other one replaces it.
    front: bool,
}

/// `whole`: the picture is wanted, not only whether there is one. None if the file could not
/// be read to the end of its tags, which says nothing about them.
pub fn read<R: Read + Seek>(file: R, len: u64, whole: bool) -> Option<Tags> {
    let mut tags = Tags::default();
    let mut reader = Reader::new(file, len);
    let _ = song(&mut reader, whole, &mut tags);
    (!reader.failed).then_some(tags)
}

/// Whether the page may decode this: a known kind, of a size that fits in memory.
pub fn usable(picture: &[u8]) -> Result<(), &'static str> {
    if !is_picture(picture) {
        return Err("Use a JPEG, PNG or WebP image");
    }
    match size(picture) {
        Some((w, h)) if w == 0 || h == 0 => Err("This image is damaged"),
        Some((w, h)) if w.max(h) <= 16_384 && w * h <= 50_000_000 => Ok(()),
        Some(_) => Err("This image is too large"),
        None => Err("This image is damaged"),
    }
}

fn is_picture(b: &[u8]) -> bool {
    b.starts_with(b"\xff\xd8\xff")
        || b.starts_with(b"\x89PNG\r\n\x1a\n")
        || (b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP"))
}

/// Width and height as the header says.
fn size(b: &[u8]) -> Option<(u64, u64)> {
    let le = |at: usize, n: usize| {
        Some(
            b.get(at..at + n)?
                .iter()
                .rev()
                .fold(0, |sum, &x| sum << 8 | u64::from(x)),
        )
    };
    match b.first()? {
        0x89 => Some((be(b.get(16..20)?), be(b.get(20..24)?))),
        b'R' => match b.get(12..16)? {
            b"VP8 " => Some((le(26, 2)? & 0x3fff, le(28, 2)? & 0x3fff)),
            b"VP8L" => le(21, 4).map(|n| ((n & 0x3fff) + 1, (n >> 14 & 0x3fff) + 1)),
            b"VP8X" => Some((le(24, 3)? + 1, le(27, 3)? + 1)),
            _ => None,
        },
        _ => {
            let mut at = 2;
            loop {
                match b.get(at..at + 2)? {
                    [0xff, 0xff] => at += 1,            // filling
                    [0xff, 0xda | 0xd9] => return None, // the image itself: too late
                    [0xff, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf] => {
                        return Some((be(b.get(at + 7..at + 9)?), be(b.get(at + 5..at + 7)?)));
                    }
                    [0xff, _] => at += 2 + be(b.get(at + 2..at + 4)?) as usize,
                    _ => return None,
                }
            }
        }
    }
}

/// Up to eight bytes, the largest first.
fn be(b: &[u8]) -> u64 {
    b.iter().fold(0, |n, &x| n << 8 | u64::from(x))
}

/// ID3's sizes: seven bits per byte.
fn synchsafe(b: &[u8]) -> Option<u64> {
    b.iter()
        .try_fold(0, |n, &x| (x < 0x80).then_some(n << 7 | u64::from(x)))
}

/// Reads pieces of a file, and stops for good once a limit is reached.
struct Reader<R> {
    file: R,
    len: u64,
    reads: u32,
    bytes: u64,
    /// The drive is gone, the file is locked or shorter than it was.
    failed: bool,
}

impl<R: Read + Seek> Reader<R> {
    fn new(file: R, len: u64) -> Self {
        Reader {
            file,
            len,
            reads: MAX_READS,
            bytes: MAX_BYTES,
            failed: false,
        }
    }
    /// All `n` bytes at `pos`, or None.
    fn at(&mut self, pos: u64, n: u64) -> Option<Vec<u8>> {
        if pos.checked_add(n)? > self.len || n > self.bytes || self.reads == 0 {
            return None;
        }
        self.reads -= 1;
        self.bytes -= n;
        let mut piece = vec![0; n as usize];
        let sought = self.file.seek(SeekFrom::Start(pos));
        if sought
            .and_then(|_| self.file.read_exact(&mut piece))
            .is_err()
        {
            (self.failed, self.reads) = (true, 0);
            return None;
        }
        Some(piece)
    }
}

impl Tags {
    fn add_title(&mut self, title: Option<String>) {
        self.title = self.title.take().or(title);
    }
    fn add_picture(&mut self, front: bool, picture: &[u8]) {
        if is_picture(picture) && (self.picture.is_none() || (front && !self.front)) {
            self.picture = Some(picture.to_vec());
            self.front = front;
        }
    }
    fn is_full(&self) -> bool {
        self.title.is_some() && self.artist.is_some() && self.front
    }
}

/// How much to read of a field of `size` bytes with a picture in it.
fn picture_bytes(size: u64, whole: bool) -> Option<u64> {
    (size <= MAX_PICTURE).then_some(if whole { size } else { size.min(HEAD) })
}

fn song<R: Read + Seek>(r: &mut Reader<R>, whole: bool, tags: &mut Tags) -> Option<()> {
    let mut start = 0;
    if r.at(0, 3)? == b"ID3" {
        start = id3(r, whole, tags)?;
        if tags.is_full() {
            return Some(());
        }
    }
    match &r.at(start, 8)?[..] {
        [b'f', b'L', b'a', b'C', ..] => flac(r, start + 4, whole, tags),
        [b'O', b'g', b'g', b'S', ..] => ogg(r, start, tags),
        [_, _, _, _, b'f', b't', b'y', b'p'] => mp4(r, whole, tags),
        _ => None,
    }
}

/* ─── ID3v2 ─── */

/// Returns where the tag ends.
fn id3<R: Read + Seek>(r: &mut Reader<R>, whole: bool, tags: &mut Tags) -> Option<u64> {
    let head = r.at(0, 10)?;
    let (major, flags) = (head[3], head[5]);
    let end = 10 + synchsafe(&head[6..])?;
    let there = end.min(r.len);
    if major < 4 && flags & 0x80 != 0 {
        // Sizes in here count the bytes as they were before the stuffing.
        let body = unstuffed(&r.at(10, there - 10)?);
        let len = body.len() as u64;
        frames(
            &mut Reader::new(Cursor::new(body), len),
            0,
            len,
            (major, flags),
            whole,
            tags,
        );
    } else {
        frames(r, 10, there, (major, flags), whole, tags);
    }
    Some(end + if flags & 0x10 != 0 { 10 } else { 0 })
}

/// ID3 can put a zero after every 0xff, so that nothing looks like sound.
fn unstuffed(b: &[u8]) -> Vec<u8> {
    let mut after = false;
    b.iter()
        .copied()
        .filter(|&x| {
            let stuffing = after && x == 0;
            after = x == 0xff;
            !stuffing
        })
        .collect()
}

fn is_frame_id(b: &[u8]) -> bool {
    b.iter()
        .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
}

fn frames<R: Read + Seek>(
    r: &mut Reader<R>,
    mut pos: u64,
    end: u64,
    (major, tag_flags): (u8, u8),
    whole: bool,
    tags: &mut Tags,
) -> Option<()> {
    if tag_flags & 0x40 != 0 {
        pos += match major {
            3 => 4 + be(&r.at(pos, 4)?),
            4 => synchsafe(&r.at(pos, 4)?)?,
            _ => return None,
        };
    }
    let (id_len, head_len) = if major == 2 { (3, 6) } else { (4, 10) };
    while pos + head_len <= end && (2..=4).contains(&major) && !tags.is_full() {
        let head = r.at(pos, head_len)?;
        let (id, rest) = head.split_at(id_len);
        if !is_frame_id(id) {
            break; // the empty space at the end
        }
        let body = pos + head_len;
        let mut size = be(&rest[..id_len]);
        if major == 4 {
            let plain = size;
            size = synchsafe(&rest[..4]).unwrap_or(plain);
            // iTunes wrote plain sizes here.
            if size != plain && !lands(r, body + size, end) && lands(r, body + plain, end) {
                size = plain;
            }
        }
        let next = body + size;
        if next > end {
            break;
        }
        frame(
            r,
            id,
            body,
            size,
            (major, tag_flags, *rest.last()?),
            whole,
            tags,
        );
        pos = next;
    }
    Some(())
}

/// Whether a frame, the empty space or the end of the tag is there.
fn lands<R: Read + Seek>(r: &mut Reader<R>, pos: u64, end: u64) -> bool {
    pos == end || (pos < end && r.at(pos, 4).is_some_and(|b| b == [0; 4] || is_frame_id(&b)))
}

fn frame<R: Read + Seek>(
    r: &mut Reader<R>,
    id: &[u8],
    body: u64,
    size: u64,
    (major, tag_flags, flags): (u8, u8, u8),
    whole: bool,
    tags: &mut Tags,
) -> Option<()> {
    let is_picture = matches!(id, b"APIC" | b"PIC");
    if !is_picture && !matches!(id, b"TIT2" | b"TT2" | b"TPE1" | b"TP1") {
        return None;
    }
    let bit = |b: u8| usize::from(flags & b != 0);
    // Packed or encrypted, and what stands before the data.
    let (closed, skip) = match major {
        2 => (0, 0),
        3 => (flags & 0xc0, bit(0x20)),
        _ => (flags & 0x0c, bit(0x40) + 4 * bit(0x01)),
    };
    if closed != 0 {
        return None;
    }
    let n = if is_picture {
        picture_bytes(size, whole)?
    } else {
        size.min(MAX_TEXT)
    };
    let mut data = r.at(body, n)?;
    if major == 4 && (tag_flags & 0x80 | flags & 0x02) != 0 {
        data = unstuffed(&data);
    }
    let (&encoding, rest) = data.get(skip..)?.split_first()?;
    if is_picture {
        let (front, picture) = attached(encoding, rest, major == 2)?;
        tags.add_picture(front, picture);
    } else if id.starts_with(b"TT") || id.starts_with(b"TI") {
        tags.add_title(text(encoding, rest));
    } else {
        tags.artist = tags.artist.take().or_else(|| text(encoding, rest));
    }
    Some(())
}

/// Whether it is the front cover, and the picture.
fn attached(encoding: u8, b: &[u8], short: bool) -> Option<(bool, &[u8])> {
    let zero = |b: &[u8]| b.iter().position(|&x| x == 0);
    let (&kind, rest) = b
        .get(if short { 3 } else { zero(b)? + 1 }..)?
        .split_first()?;
    let described = match encoding {
        1 | 2 => rest.chunks_exact(2).position(|c| c == [0, 0])? * 2 + 2,
        _ => zero(rest)? + 1,
    };
    Some((kind == 3, rest.get(described..)?))
}

/// Latin-1 with letters where that has control characters; many programs write this instead.
fn windows_1252(b: u8) -> char {
    const LETTERS: [char; 32] = [
        '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž',
        '\u{8f}', '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}',
        'ž', 'Ÿ',
    ];
    match b {
        0x80..=0x9f => LETTERS[usize::from(b - 0x80)],
        _ => b.into(),
    }
}

fn text(encoding: u8, b: &[u8]) -> Option<String> {
    clean(&match encoding {
        // Often UTF-8 in truth.
        0 => String::from_utf8(b.to_vec())
            .unwrap_or_else(|_| b.iter().map(|&x| windows_1252(x)).collect()),
        1 | 2 => {
            let big = match b.get(..2) {
                Some([0xfe, 0xff]) => true,
                Some([0xff, 0xfe]) => false,
                _ => encoding == 2,
            };
            let units = b.chunks_exact(2).map(|c| match big {
                true => u16::from_be_bytes([c[0], c[1]]),
                false => u16::from_le_bytes([c[0], c[1]]),
            });
            String::from_utf16_lossy(&units.collect::<Vec<_>>())
        }
        3 => String::from_utf8_lossy(b).into_owned(),
        _ => return None,
    })
}

/// Without what breaks a line or turns the text around it. A zero stands between two values.
fn clean(s: &str) -> Option<String> {
    let one = |value: &str| {
        let shown = value.chars().filter_map(|c| match c {
            '\t' | '\r' | '\n' => Some(' '),
            '\u{feff}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' => None,
            c => (!c.is_control()).then_some(c),
        });
        shown.collect::<String>().trim().to_owned()
    };
    let values: Vec<_> = s.split('\0').map(one).filter(|v| !v.is_empty()).collect();
    let all: String = values.join(", ").chars().take(MAX_CHARS).collect();
    (!all.is_empty()).then_some(all)
}

/* ─── FLAC and Ogg ─── */

fn flac<R: Read + Seek>(
    r: &mut Reader<R>,
    mut pos: u64,
    whole: bool,
    tags: &mut Tags,
) -> Option<()> {
    while !tags.is_full() {
        let head = r.at(pos, 4)?;
        let size = be(&head[1..]);
        match head[0] & 0x7f {
            4 => _ = comments(&r.at(pos + 4, size)?, tags),
            6 => {
                if let Some(n) = picture_bytes(size, whole) {
                    _ = flac_picture(&r.at(pos + 4, n)?, tags);
                }
            }
            _ => {}
        }
        if head[0] & 0x80 != 0 {
            break;
        }
        pos += 4 + size;
    }
    Some(())
}

/// The block may be cut off.
fn flac_picture(b: &[u8], tags: &mut Tags) -> Option<()> {
    let mut at = 4;
    for _ in 0..2 {
        // The kind of file, and the description.
        at += 4 + be(b.get(at..at + 4)?) as usize;
    }
    at += 16;
    let size = be(b.get(at..at + 4)?) as usize;
    let rest = &b[at + 4..];
    tags.add_picture(be(&b[..4]) == 3, &rest[..size.min(rest.len())]);
    Some(())
}

/// The list that FLAC, Vorbis and Opus share.
fn comments(b: &[u8], tags: &mut Tags) -> Option<()> {
    let number = |at: usize| Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?) as usize);
    let mut at = 4 + number(0)?;
    let count = number(at)?;
    at += 4;
    let mut artists = String::new();
    for _ in 0..count {
        let Some(field) = number(at).and_then(|n| b.get(at + 4..at + 4 + n)) else {
            break;
        };
        at += 4 + field.len();
        let Some(is) = field.iter().position(|&c| c == b'=') else {
            continue;
        };
        let value = &field[is + 1..];
        let words =
            || String::from_utf8_lossy(&value[..value.len().min(MAX_TEXT as usize)]).into_owned();
        match &field[..is].to_ascii_uppercase()[..] {
            b"TITLE" => tags.add_title(clean(&words())),
            b"ARTIST" if artists.len() < MAX_CHARS => artists += &format!("{}\0", words()),
            b"METADATA_BLOCK_PICTURE" => _ = base64(value).and_then(|p| flac_picture(&p, tags)),
            _ => {}
        }
    }
    tags.artist = tags.artist.take().or_else(|| clean(&artists));
    Some(())
}

fn base64(b: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(b.len() / 4 * 3);
    let (mut held, mut bits) = (0u32, 0);
    for &c in b {
        let value = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => break,
            _ => return None,
        };
        held = held << 6 | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((held >> bits) as u8);
        }
    }
    Some(out)
}

/// The tags are the second packet of the first stream.
fn ogg<R: Read + Seek>(r: &mut Reader<R>, mut pos: u64, tags: &mut Tags) -> Option<()> {
    let mut stream = None;
    let (mut packets, mut packet) = (0, Vec::new());
    loop {
        let head = r.at(pos, 27)?;
        if !head.starts_with(b"OggS") {
            return None;
        }
        let pieces = r.at(pos + 27, head[26].into())?;
        let body = pos + 27 + pieces.len() as u64;
        let size = pieces.iter().map(|&n| u64::from(n)).sum::<u64>();
        pos = body + size;
        if *stream.get_or_insert(be(&head[14..18])) != be(&head[14..18]) {
            continue;
        }
        let page = r.at(body, size)?;
        let mut rest = &page[..];
        for &n in &pieces {
            let (piece, after) = rest.split_at(n.into());
            rest = after;
            if packets == 1 {
                packet.extend_from_slice(piece);
            }
            if n < 255 {
                packets += 1;
                if packets == 2 {
                    let list = packet
                        .strip_prefix(b"\x03vorbis")
                        .or(packet.strip_prefix(b"OpusTags"))?;
                    return comments(list, tags);
                }
            }
        }
    }
}

/* ─── MP4 ─── */

/// What is inside the first box of that name between `pos` and `end`.
fn find<R: Read + Seek>(
    r: &mut Reader<R>,
    (mut pos, end): (u64, u64),
    name: &[u8; 4],
) -> Option<(u64, u64)> {
    while pos + 8 <= end {
        let head = r.at(pos, 8)?;
        let (mut size, mut start) = (be(&head[..4]), 8);
        if size == 1 {
            (size, start) = (be(&r.at(pos + 8, 8)?), 16);
        } else if size == 0 {
            size = end - pos;
        }
        if size < start || size > end - pos {
            return None;
        }
        if &head[4..] == name {
            return Some((pos + start, pos + size));
        }
        pos += size;
    }
    None
}

fn mp4<R: Read + Seek>(r: &mut Reader<R>, whole: bool, tags: &mut Tags) -> Option<()> {
    let moov = find(r, (0, r.len), b"moov")?;
    let udta = find(r, moov, b"udta")?;
    let (start, end) = find(r, udta, b"meta")?;
    // Four more bytes stand before the boxes, except in QuickTime files.
    let list = find(r, (start + 4, end), b"ilst").or_else(|| find(r, (start, end), b"ilst"))?;
    tags.title = mp4_text(r, list, b"\xa9nam");
    tags.artist = mp4_text(r, list, b"\xa9ART");
    let (mut pos, end) = find(r, list, b"covr")?;
    while let Some((start, next)) = find(r, (pos, end), b"data") {
        if let Some(n) = picture_bytes(next - start, whole) {
            tags.add_picture(true, r.at(start, n)?.get(8..)?);
        }
        pos = next;
    }
    Some(())
}

fn mp4_text<R: Read + Seek>(r: &mut Reader<R>, list: (u64, u64), name: &[u8; 4]) -> Option<String> {
    let item = find(r, list, name)?;
    let (start, end) = find(r, item, b"data")?;
    let data = r.at(start, (end - start).min(MAX_TEXT))?;
    // Kind 2 is UTF-16, the rest is UTF-8.
    text(if *data.get(3)? == 2 { 2 } else { 3 }, data.get(8..)?)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::ErrorKind;

    pub(crate) fn png(w: u32, h: u32) -> Vec<u8> {
        let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        b.extend([w.to_be_bytes(), h.to_be_bytes()].concat());
        b.extend([8, 2, 0, 0, 0]);
        b
    }
    fn jpeg(w: u16, h: u16) -> Vec<u8> {
        // An Exif part with a small picture inside, which must not be taken for the size.
        let mut b = b"\xff\xd8\xff\xe1\x00\x0b\xff\xc0\x00\x11\x08\0\x01\0\x01".to_vec();
        b.extend(b"\xff\xff\xc2\x00\x11\x08");
        b.extend([h.to_be_bytes(), w.to_be_bytes()].concat());
        b.extend([3, 0xff, 0, 0xff, 0, 0]);
        b
    }
    fn webp(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        [
            b"RIFF\x40\0\0\0WEBP",
            &kind[..],
            b"\x20\0\0\0",
            body,
            &[0; 16],
        ]
        .concat()
    }

    fn synchsafe_bytes(n: usize) -> [u8; 4] {
        [21, 14, 7, 0].map(|s| (n >> s) as u8 & 0x7f)
    }
    fn frame(major: u8, id: &str, flags: u8, data: &[u8]) -> Vec<u8> {
        let n = data.len();
        let size = match major {
            2 => (n as u32).to_be_bytes()[1..].to_vec(),
            3 => (n as u32).to_be_bytes().to_vec(),
            _ => synchsafe_bytes(n).to_vec(),
        };
        let flags: &[u8] = if major == 2 { &[] } else { &[0, flags] };
        [id.as_bytes(), &size, flags, data].concat()
    }
    pub(crate) fn id3(major: u8, flags: u8, frames: &[Vec<u8>]) -> Vec<u8> {
        let body = [frames.concat(), vec![0; 20]].concat();
        let mut b = vec![b'I', b'D', b'3', major, 0, flags];
        b.extend(synchsafe_bytes(body.len()));
        b.extend(body);
        b.extend(b"\xff\xfb\x90\x64 the sound itself");
        b
    }
    fn utf16(bom: bool, big: bool, s: &str) -> Vec<u8> {
        let text = format!("{}{s}", if bom { "\u{feff}" } else { "" });
        text.encode_utf16()
            .flat_map(|u| {
                if big {
                    u.to_be_bytes()
                } else {
                    u.to_le_bytes()
                }
            })
            .collect()
    }
    fn apic(kind: u8, picture: &[u8]) -> Vec<u8> {
        [b"\0image/jpeg\0", &[kind][..], b"desc\0", picture].concat()
    }
    pub(crate) fn mp3(title: &str, artist: &str, picture: Option<&[u8]>) -> Vec<u8> {
        let text = |s: &str| [&[3], s.as_bytes()].concat();
        let mut frames = vec![
            frame(4, "TIT2", 0, &text(title)),
            frame(4, "TPE1", 0, &text(artist)),
        ];
        frames.extend(picture.map(|p| frame(4, "APIC", 0, &apic(3, p))));
        id3(4, 0, &frames)
    }

    fn flac_picture(kind: u32, picture: &[u8]) -> Vec<u8> {
        let n = |n: usize| (n as u32).to_be_bytes();
        let mut b = [&kind.to_be_bytes()[..], &n(9), b"image/png", &n(2), b"hi"].concat();
        b.extend([0; 16]);
        b.extend(n(picture.len()));
        b.extend(picture);
        b
    }
    fn comments(list: &[&str]) -> Vec<u8> {
        let one = |s: &str| [&(s.len() as u32).to_le_bytes()[..], s.as_bytes()].concat();
        let mut b = one("the vendor");
        b.extend((list.len() as u32).to_le_bytes());
        b.extend(list.iter().flat_map(|s| one(s)));
        b
    }
    fn flac(blocks: &[(u8, Vec<u8>)]) -> Vec<u8> {
        let mut b = b"fLaC\0\0\0\x22".to_vec();
        b.extend([0; 34]);
        for (i, (kind, body)) in blocks.iter().enumerate() {
            let last = if i + 1 == blocks.len() { 0x80 } else { 0 };
            b.push(kind | last);
            b.extend(&(body.len() as u32).to_be_bytes()[1..]);
            b.extend(body);
        }
        b.extend(b"\xff\xf8 the sound itself");
        b
    }

    /// Pages of at most `per` pieces of 255 bytes, with a page of another stream between.
    fn ogg(packets: &[Vec<u8>], per: usize) -> Vec<u8> {
        let page = |serial: u8, lacing: &[u8], body: &[u8]| {
            let mut p = b"OggS\0\0".to_vec();
            p.extend([0; 8]);
            p.extend([serial, 0, 0, 0]);
            p.extend([0; 8]);
            p.push(lacing.len() as u8);
            p.extend(lacing);
            p.extend(body);
            p
        };
        let mut out = Vec::new();
        for packet in packets {
            let mut pieces: Vec<&[u8]> = packet.chunks(255).collect();
            if packet.len() % 255 == 0 {
                pieces.push(&[]);
            }
            for group in pieces.chunks(per) {
                let lacing: Vec<u8> = group.iter().map(|p| p.len() as u8).collect();
                out.extend(page(7, &lacing, &group.concat()));
                out.extend(page(9, &[3], b"xyz"));
            }
        }
        out
    }
    fn to_base64(b: &[u8]) -> String {
        const SET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        b.chunks(3)
            .flat_map(|c| {
                let n = (0..3).fold(0, |n, i| n << 8 | *c.get(i).unwrap_or(&0) as usize);
                (0..4).map(move |i| match i <= c.len() {
                    true => SET[n >> (18 - 6 * i) & 63] as char,
                    false => '=',
                })
            })
            .collect()
    }

    fn atom(name: &[u8; 4], body: &[u8]) -> Vec<u8> {
        [&(body.len() as u32 + 8).to_be_bytes()[..], name, body].concat()
    }
    fn data(kind: u8, body: &[u8]) -> Vec<u8> {
        atom(b"data", &[&[0, 0, 0, kind, 0, 0, 0, 0], body].concat())
    }
    fn mp4(items: &[Vec<u8>]) -> Vec<u8> {
        let meta = [
            &[0; 4][..],
            &atom(b"hdlr", &[0; 25]),
            &atom(b"ilst", &items.concat()),
        ];
        let udta = atom(b"udta", &atom(b"meta", &meta.concat()));
        let mut b = atom(b"ftyp", b"M4A \0\0\0\0");
        // The sound comes first, with its size in 64 bits.
        b.extend(b"\0\0\0\x01mdat\0\0\0\0\0\0\0\x15sound");
        b.extend(atom(b"moov", &[atom(b"mvhd", &[0; 100]), udta].concat()));
        b
    }

    /// Counts what is read of it.
    struct Counted<'a>(Cursor<&'a [u8]>, u64, u32);
    impl Read for Counted<'_> {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            let n = self.0.read(buf)?;
            self.1 += n as u64;
            self.2 += 1;
            Ok(n)
        }
    }
    impl Seek for Counted<'_> {
        fn seek(&mut self, to: SeekFrom) -> std::io::Result<u64> {
            self.0.seek(to)
        }
    }

    /// A drive that answers this many reads, and then no more.
    struct Failing<'a>(Cursor<&'a [u8]>, u32);
    impl Read for Failing<'_> {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            self.1 = self.1.checked_sub(1).ok_or(ErrorKind::TimedOut)?;
            self.0.read(buf)
        }
    }
    impl Seek for Failing<'_> {
        fn seek(&mut self, to: SeekFrom) -> std::io::Result<u64> {
            self.0.seek(to)
        }
    }

    fn tags(b: &[u8]) -> Tags {
        read(Cursor::new(b), b.len() as u64, true).unwrap()
    }
    fn names(b: &[u8]) -> (Option<String>, Option<String>) {
        let t = tags(b);
        (t.title, t.artist)
    }
    fn some(title: &str, artist: &str) -> (Option<String>, Option<String>) {
        (Some(title.into()), Some(artist.into()))
    }

    #[test]
    fn id3_texts_in_every_encoding() {
        let of = |major, title: Vec<u8>, artist: Vec<u8>| {
            names(&id3(
                major,
                0,
                &[
                    frame(major, "TIT2", 0, &title),
                    frame(major, "TPE1", 0, &artist),
                ],
            ))
        };
        let with = |enc: u8, b: Vec<u8>| [vec![enc], b].concat();
        assert_eq!(
            of(
                3,
                b"\0Caf\xe9\0".to_vec(),
                with(1, utf16(true, false, "米津玄師"))
            ),
            some("Café", "米津玄師")
        );
        assert_eq!(
            of(
                3,
                with(1, utf16(true, true, "夜に駆ける")),
                with(1, utf16(false, false, "ゆず"))
            ),
            some("夜に駆ける", "ゆず")
        );
        assert_eq!(
            of(
                4,
                with(3, "さくら🌸".into()),
                with(2, utf16(false, true, "宇多田ヒカル"))
            ),
            some("さくら🌸", "宇多田ヒカル")
        );
        // Marked as Latin-1, but written as UTF-8.
        assert_eq!(
            of(3, with(0, "森".into()), b"\0B".to_vec()),
            some("森", "B")
        );
        // Marked as Latin-1, but written by Windows; 0x81 is no letter there.
        assert_eq!(
            of(
                3,
                b"\0Don\x92t Stop\x81".to_vec(),
                b"\0\x8cuvre \x96 Live\x85 \x80\x9f\xff".to_vec()
            ),
            some("Don’t Stop", "Œuvre – Live… €Ÿÿ")
        );
        let old = id3(
            2,
            0,
            &[frame(2, "TT2", 0, b"\0Old"), frame(2, "TP1", 0, b"\0Older")],
        );
        assert_eq!(names(&old), some("Old", "Older"));
    }

    #[test]
    fn texts_are_made_safe_to_show() {
        let title = |s: &str| names(&mp3(s, "x", None)).0;
        assert_eq!(
            title("  a\r\n\tb\u{7}\u{202e}c\u{feff} ").as_deref(),
            Some("a   bc")
        );
        assert_eq!(title(" \0 \u{1}"), None);
        assert_eq!(title("One\0Two\0").as_deref(), Some("One, Two"));
        assert_eq!(title(&"é".repeat(201)), Some("é".repeat(200)));
    }

    #[test]
    fn id3_gives_the_front_cover_or_else_the_first_picture() {
        let picture = |kind, w| frame(3, "APIC", 0, &apic(kind, &png(w, 9)));
        let of = |frames: &[Vec<u8>]| tags(&id3(3, 0, frames)).picture;
        assert_eq!(
            of(&[picture(0, 1), picture(3, 2), picture(3, 4)]),
            Some(png(2, 9))
        );
        assert_eq!(of(&[picture(4, 1), picture(5, 2)]), Some(png(1, 9)));
        let short = [b"\0PNG\x03\0", &png(5, 5)[..]].concat();
        assert_eq!(
            tags(&id3(2, 0, &[frame(2, "PIC", 0, &short)])).picture,
            Some(png(5, 5))
        );
        // The description in UTF-16, one letter of which ends in a zero byte.
        let wide = [
            b"\x01image/png\0\x03",
            &utf16(true, false, "aĀ")[..],
            b"\0\0",
            &png(6, 6),
        ]
        .concat();
        assert_eq!(of(&[frame(3, "APIC", 0, &wide)]), Some(png(6, 6)));
    }

    #[test]
    fn id3_variants_that_change_the_bytes() {
        let picture = [&jpeg(3, 3)[..], b"\xff\0\xff\xe0"].concat();
        let mut stuffed = Vec::new();
        for &b in &apic(3, &picture) {
            stuffed.push(b);
            if b == 0xff {
                stuffed.push(0);
            }
        }
        let title = |major| frame(major, "TIT2", 0, b"\0T");
        // The frame's size counts the bytes without the stuffing.
        let mut whole = frame(3, "APIC", 0, &apic(3, &picture));
        whole.splice(10.., stuffed.clone());
        let old = tags(&id3(3, 0x80, &[whole, title(3)]));
        assert_eq!(
            (old.picture, old.title),
            (Some(picture.clone()), Some("T".into()))
        );
        let new = tags(&id3(4, 0, &[frame(4, "APIC", 0x02, &stuffed), title(4)]));
        assert_eq!(
            (new.picture, new.title),
            (Some(picture.clone()), Some("T".into()))
        );

        // A length and a group before the data; packed and encrypted frames are left out.
        let extra = frame(4, "TIT2", 0x41, b"\x07\0\0\0\x03\x03Yes");
        let packed = frame(4, "TPE1", 0x08, b"\x03No");
        assert_eq!(
            names(&id3(4, 0, &[extra, packed])),
            (Some("Yes".into()), None)
        );
        let group = frame(3, "TIT2", 0x20, b"\x07\0Yes");
        assert_eq!(
            names(&id3(3, 0, &[group, frame(3, "TPE1", 0x80, b"\0No")])),
            (Some("Yes".into()), None)
        );

        // iTunes wrote sizes of v2.4 the old way.
        let mut wrong = frame(
            4,
            "APIC",
            0,
            &apic(3, &[&png(1, 1)[..], &[1; 300]].concat()),
        );
        let n = wrong.len() as u32 - 10;
        wrong[4..8].copy_from_slice(&n.to_be_bytes());
        assert_eq!(
            names(&id3(4, 0, &[wrong, title(4)])).0.as_deref(),
            Some("T")
        );

        // An extra header before the frames.
        let longer = [b"\0\0\0\x06\0\0\0\0\0\0".to_vec(), title(3)];
        assert_eq!(names(&id3(3, 0x40, &longer)).0.as_deref(), Some("T"));
        let longer = [b"\0\0\0\x06\x01\0".to_vec(), title(4)];
        assert_eq!(names(&id3(4, 0x40, &longer)).0.as_deref(), Some("T"));
    }

    #[test]
    fn flac_also_behind_an_id3_tag() {
        let song = flac(&[
            (1, vec![0; 50]),
            (6, flac_picture(4, &png(1, 1))),
            (
                4,
                comments(&["title=ノルウェイの森", "ARTIST=A", "Artist=B", "nonsense"]),
            ),
            (6, flac_picture(3, &png(2, 2))),
        ]);
        assert_eq!(names(&song), some("ノルウェイの森", "A, B"));
        assert_eq!(tags(&song).picture, Some(png(2, 2)));
        let mut behind = id3(3, 0, &[frame(3, "COMM", 0, b"\0x")]);
        behind.truncate(behind.len() - b"\xff\xfb\x90\x64 the sound itself".len());
        behind.extend(&song);
        assert_eq!(names(&behind), some("ノルウェイの森", "A, B"));
    }

    #[test]
    fn ogg_vorbis_and_opus_with_a_picture_over_several_pages() {
        let picture = [png(3, 3), vec![7; 3000]].concat();
        let field = format!(
            "METADATA_BLOCK_PICTURE={}",
            to_base64(&flac_picture(3, &picture))
        );
        let list = comments(&[&field, "TITLE=Lied", "ARTIST=Jemand"]);
        let vorbis = [
            b"\x01vorbis".to_vec(),
            [b"\x03vorbis", &list[..], b"\x01"].concat(),
        ];
        let opus = [b"OpusHead".to_vec(), [b"OpusTags", &list[..]].concat()];
        for (packets, per) in [(&vorbis, 4), (&opus, 1), (&opus, 255)] {
            let song = ogg(packets, per);
            assert_eq!(names(&song), some("Lied", "Jemand"));
            assert_eq!(tags(&song).picture.as_ref(), Some(&picture));
        }
        // A packet that ends exactly at the end of a piece.
        let mut even = [b"OpusTags", &comments(&["TITLE=Lied"])[..]].concat();
        even.resize(510, 0);
        assert_eq!(
            names(&ogg(&[b"OpusHead".to_vec(), even], 2)).0.as_deref(),
            Some("Lied")
        );
    }

    #[test]
    fn mp4_with_its_tags_behind_the_sound() {
        let song = mp4(&[
            atom(b"\xa9too", &data(1, b"x")),
            atom(b"\xa9nam", &data(1, "残響散歌".as_bytes())),
            atom(b"\xa9ART", &data(2, &utf16(false, true, "Aimer"))),
            atom(
                b"covr",
                &[data(13, b"broken"), data(14, &png(4, 4))].concat(),
            ),
        ]);
        assert_eq!(names(&song), some("残響散歌", "Aimer"));
        assert_eq!(tags(&song).picture, Some(png(4, 4)));
    }

    #[test]
    fn only_jpeg_png_and_webp_count_whatever_the_tag_says() {
        for no in [
            &b"<svg xmlns='http://www.w3.org/2000/svg'/>"[..],
            b"GIF89a\x01\0\x01\0",
            b"BM......",
            b"https://x/y.jpg",
            b"RIFF\0\0\0\0WAVEfmt ",
            b"",
        ] {
            assert_eq!(tags(&mp3("a", "b", Some(no))).picture, None);
            assert!(usable(no).is_err());
        }
        for yes in [png(1, 1), jpeg(1, 1), webp(b"VP8X", &[0; 10])] {
            assert_eq!(tags(&mp3("a", "b", Some(&yes))).picture, Some(yes));
        }
    }

    #[test]
    fn a_picture_must_fit_in_memory_once_unpacked() {
        let vp8 = |w: u16, h: u16| {
            let size = [w.to_le_bytes(), h.to_le_bytes()].concat();
            webp(b"VP8 ", &[b"\0\0\0\x9d\x01\x2a", &size[..]].concat())
        };
        let vp8l = |w: u32, h: u32| {
            webp(
                b"VP8L",
                &[&[0x2f][..], &((h - 1) << 14 | (w - 1)).to_le_bytes()].concat(),
            )
        };
        let vp8x = |w: u32, h: u32| {
            let size = [&(w - 1).to_le_bytes()[..3], &(h - 1).to_le_bytes()[..3]].concat();
            webp(b"VP8X", &[&[0; 4][..], &size].concat())
        };
        for ok in [
            png(10_000, 5000),
            jpeg(5000, 10_000),
            vp8(5000, 10_000),
            vp8l(10_000, 5000),
            vp8x(5000, 10_000),
            png(16_384, 1),
        ] {
            assert_eq!(usable(&ok), Ok(()));
        }
        for big in [
            png(10_000, 5001),
            jpeg(5001, 10_000),
            vp8(5001, 10_000),
            vp8l(10_000, 5001),
            vp8x(5001, 10_000),
            png(16_385, 1),
            png(0, 9),
            png(u32::MAX, u32::MAX),
        ] {
            assert!(usable(&big).is_err());
        }
        // No size to be found.
        assert!(usable(&jpeg(1, 1)[..16]).is_err());
        assert!(usable(b"\xff\xd8\xff\xda\0\0").is_err());
    }

    fn examples() -> Vec<Vec<u8>> {
        let p = png(2, 2);
        let field = format!("METADATA_BLOCK_PICTURE={}", to_base64(&flac_picture(3, &p)));
        let list = comments(&["TITLE=T", "ARTIST=A", &field]);
        vec![
            mp3("Title", "Artist", Some(&p)),
            id3(
                3,
                0xc0,
                &[
                    b"\0\0\0\x06\0\0\0\0\0\0".to_vec(),
                    frame(
                        3,
                        "TIT2",
                        0,
                        &[&[1][..], &utf16(true, false, "日本")].concat(),
                    ),
                    frame(3, "APIC", 0, &apic(0, &p)),
                ],
            ),
            id3(
                2,
                0,
                &[
                    frame(2, "TT2", 0, b"\0Old"),
                    frame(2, "PIC", 0, &[b"\0PNG\x03\0", &p[..]].concat()),
                ],
            ),
            flac(&[(4, list.clone()), (6, flac_picture(3, &p))]),
            ogg(
                &[b"OpusHead".to_vec(), [b"OpusTags", &list[..]].concat()],
                2,
            ),
            mp4(&[
                atom(b"\xa9nam", &data(1, b"T")),
                atom(b"\xa9ART", &data(2, &utf16(false, true, "A"))),
                atom(b"covr", &data(14, &p)),
            ]),
        ]
    }

    #[test]
    fn broken_files_never_crash_or_hang() {
        for (i, song) in examples().into_iter().enumerate() {
            assert!(tags(&song).picture.is_some(), "example {i}");
            for end in 0..song.len() {
                tags(&song[..end]);
                // The length on record is wrong.
                read(Cursor::new(&song[..end]), song.len() as u64, false);
            }
            for at in 0..song.len() {
                for value in [0, 1, 0x7f, 0x80, 0xff] {
                    let mut b = song.clone();
                    b[at] = value;
                    tags(&b);
                    let end = b.len().min(at + 4);
                    b[at..end].fill(value);
                    if let Some(p) = tags(&b).picture {
                        let _ = usable(&p);
                    }
                }
            }
            let mut random = 0x2545_f491_4f6c_dd1d_u64;
            for _ in 0..3000 {
                let mut b = song.clone();
                for _ in 0..6 {
                    random ^= random << 13;
                    random ^= random >> 7;
                    random ^= random << 17;
                    let at = random as usize % b.len();
                    b[at] = (random >> 40) as u8;
                }
                tags(&b);
            }
        }
        for picture in [
            png(9, 9),
            jpeg(9, 9),
            webp(b"VP8 ", &[1; 10]),
            webp(b"VP8L", &[0x2f; 5]),
            webp(b"VP8X", &[9; 10]),
        ] {
            for end in 0..picture.len() {
                let _ = usable(&picture[..end]);
            }
        }
    }

    #[test]
    fn a_file_that_can_not_be_read_is_not_one_without_tags() {
        for (i, song) in examples().iter().enumerate() {
            let len = song.len() as u64;
            let mut file = Counted(Cursor::new(song), 0, 0);
            assert!(read(&mut file, len, true).is_some());
            for reads in 0..file.2 {
                let file = Failing(Cursor::new(song), reads);
                assert_eq!(read(file, len, true), None, "example {i}, {reads} reads");
            }
            assert!(read(Failing(Cursor::new(song), file.2), len, true).is_some());
        }
    }

    #[test]
    fn a_file_can_not_keep_the_reader_busy() {
        // A million empty frames, atoms and pages.
        let mut frames = id3(3, 0, &[]);
        frames.splice(6..10, synchsafe_bytes(10_000_000));
        frames.splice(10.., b"XXXX\0\0\0\0\0\0".repeat(1_000_000));
        let mut atoms = atom(b"ftyp", b"M4A ");
        atoms.extend(b"\0\0\0\x08free".repeat(1_000_000));
        let pages = ogg(&[b"OpusHead".to_vec(), vec![0; 255 * 4000]], 1);
        for song in [frames, atoms, pages] {
            let mut file = Counted(Cursor::new(&song), 0, 0);
            assert_eq!(
                read(&mut file, song.len() as u64, true),
                Some(Tags::default())
            );
            assert!((1000..=MAX_READS).contains(&file.2), "{} reads", file.2);
        }
        // One that claims to be larger than it is, and a picture beyond the limit.
        let mut huge = mp3("T", "A", None);
        huge.splice(6..10, [0x7f; 4]);
        read(Cursor::new(&huge), u64::MAX, true);
        let big = [png(1, 1), vec![0; MAX_PICTURE as usize]].concat();
        for whole in [true, false] {
            let song = mp3("T", "A", Some(&big));
            let t = read(Cursor::new(&song), song.len() as u64, whole).unwrap();
            assert_eq!((t.title.as_deref(), t.picture), (Some("T"), None));
        }
    }

    #[test]
    fn a_list_needs_only_a_few_bytes_of_each_file() {
        let picture = [png(9, 9), vec![5; 3_000_000]].concat();
        let mut songs = vec![mp3("T", "A", Some(&picture))];
        songs.push(flac(&[
            (6, flac_picture(3, &picture)),
            (4, comments(&["TITLE=T", "ARTIST=A"])),
        ]));
        songs.push(mp4(&[
            atom(b"covr", &data(14, &picture)),
            atom(b"\xa9nam", &data(1, b"T")),
            atom(b"\xa9ART", &data(1, b"A")),
        ]));
        for song in songs {
            let mut file = Counted(Cursor::new(&song), 0, 0);
            let t = read(&mut file, song.len() as u64, false).unwrap();
            assert_eq!(
                (t.title.as_deref(), t.artist.as_deref()),
                (Some("T"), Some("A"))
            );
            assert!(t.picture.unwrap().starts_with(b"\x89PNG"));
            assert!(file.1 < 6000, "{} bytes", file.1);
        }
    }
}
