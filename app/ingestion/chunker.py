"""
app/ingestion/chunker.py
=========================
Module thực hiện thuật toán Section-Based Parent-Child Chunking.
Tách văn bản Markdown thành:
 1. ParentSection: Lưu ngữ cảnh lớn của từng Section (Abstract, Intro, Method...)
 2. ChildChunk:    Lưu các đoạn nhỏ để tính Vector Embedding & lưu vào Vector DB
"""

import re
import sys
from dataclasses import dataclass
from pathlib import Path

# Tự động thêm thư mục gốc dự án vào sys.path khi chạy file trực tiếp
BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from app.config import settings

# ──────────────────────────────────────────────────────────────────────────────
# DATA CLASSES
# ──────────────────────────────────────────────────────────────────────────────

@dataclass
class ParentSection:
    """Đại diện cho 1 Section lớn trong bài báo (Parent context)."""
    section_id: str
    section_name: str
    text: str
    page_start: int | None = None  # Trang chứa ký tự đầu của section (None nếu tài liệu
    page_end: int | None = None    # không có marker trang / nằm trước marker đầu tiên).
                                   # page_end = trang chứa ký tự cuối của section.


@dataclass
class ChildChunk:
    """Đại diện cho 1 Chunk nhỏ phục vụ tìm kiếm Vector (Child context)."""
    chunk_id: str
    parent_section_id: str
    parent_section_name: str
    paper_id: str
    text: str
    is_table: bool = False
    page_num: int | None = None    # Trang PDF chứa ký tự đầu tiên của chunk (kế thừa
                                    # xuyên section, xem create_child_chunks). None nếu
                                    # parser không chèn được marker trang (vd fallback
                                    # fitz thuần trong app/ingestion/parser.py), hoặc
                                    # chunk nằm trước marker đầu tiên của tài liệu.
    char_start: int | None = None  # Vị trí bắt đầu của chunk trong text của
                                    # ParentSection (SAU KHI đã bỏ marker trang) -
                                    # dùng cho small-to-big expansion sau này.
    char_end: int | None = None    # Vị trí kết thúc, cùng hệ toạ độ với char_start.
    level: int = 0                 # 0 = chunk thường; >0 dành cho RAPTOR summary
                                    # node (Phase 5) - chưa tính ở đây, chỉ khai báo
                                    # trước cho khớp cột `level` đã có sẵn trong schema.


# ──────────────────────────────────────────────────────────────────────────────
# HELPER: phát hiện Markdown table
# ──────────────────────────────────────────────────────────────────────────────

# Markdown table chuẩn có ít nhất 2 dòng: dòng header "|...|" và dòng phân cách "|---|"
_TABLE_PATTERN = re.compile(r"^\|.+\|[\s]*$", re.MULTILINE)
_TABLE_SEP_PATTERN = re.compile(r"^\|[\s\-\|:]+\|[\s]*$", re.MULTILINE)


def _is_table_chunk(text: str) -> bool:
    """Trả về True nếu đoạn văn bản chứa Markdown table."""
    return bool(_TABLE_PATTERN.search(text)) and bool(_TABLE_SEP_PATTERN.search(text))


# ──────────────────────────────────────────────────────────────────────────────
# HELPER: trích xuất + gỡ bỏ marker số trang do parser.py chèn vào
# ──────────────────────────────────────────────────────────────────────────────

_PAGE_MARKER = re.compile(r"<!-- page:(\d+) -->\n?")
_TRAILING_PAGE_MARKER = re.compile(r"<!-- page:\d+ -->\s*$")


def _strip_page_markers(text: str) -> tuple[str, list[tuple[int, int]]]:
    """
    Gỡ bỏ marker "<!-- page:N -->" (do parser.py chèn vào) khỏi `text`, trả về
    bản text đã làm sạch cùng danh sách (offset, page_num) đánh dấu vị trí BẮT
    ĐẦU của từng trang trong bản text đã làm sạch đó - dùng để tra cứu page_num
    cho từng ChildChunk theo vị trí ký tự bắt đầu của nó (xem _page_at).

    Nếu `text` không có marker nào (vd fallback fitz thuần trong parser.py
    không chèn marker), trả về nguyên text và danh sách breakpoints rỗng.
    """
    breakpoints: list[tuple[int, int]] = []
    cleaned_parts: list[str] = []
    cleaned_len = 0
    last_end = 0
    for m in _PAGE_MARKER.finditer(text):
        cleaned_parts.append(text[last_end:m.start()])
        cleaned_len += m.start() - last_end
        breakpoints.append((cleaned_len, int(m.group(1))))
        last_end = m.end()
    cleaned_parts.append(text[last_end:])
    return "".join(cleaned_parts), breakpoints


def _page_at(breakpoints: list[tuple[int, int]], offset: int) -> int | None:
    """
    Trả về page_num đang hiệu lực tại vị trí `offset` trong text đã làm sạch
    (theo breakpoints từ _strip_page_markers). None nếu breakpoints rỗng hoặc
    `offset` nằm trước marker đầu tiên.
    """
    page = None
    for bp_offset, bp_page in breakpoints:
        if bp_offset <= offset:
            page = bp_page
        else:
            break
    return page


# ──────────────────────────────────────────────────────────────────────────────
# HELPER: cắt văn bản tại ranh giới câu (không cắt giữa chừng một từ)
# ──────────────────────────────────────────────────────────────────────────────

# Dấu kết thúc câu: ".", "!", "?", "..." theo sau là khoảng trắng hoặc xuống dòng
_SENTENCE_BOUNDARY = re.compile(r'(?<=[.!?])\s+')


def _find_split_point(text: str, target: int) -> int:
    """
    Tìm vị trí cắt gần nhất với `target` mà không cắt giữa chừng một từ/câu.
    Ưu tiên theo thứ tự: ranh giới đoạn (\\n\\n) > ranh giới câu > ranh giới từ.
    """
    if target >= len(text):
        return len(text)

    # 1. Ưu tiên: tìm xuống dòng đôi (\\n\\n) trong vùng [target*0.25, target]
    search_start = int(target * 0.25)  
    para_boundary = text.rfind("\n\n", search_start, target)
    if para_boundary != -1:
        return para_boundary + 2

    # 2. Tìm ranh giới câu (.  !  ?) trong vùng [target*0.18, target]
    search_start = int(target * 0.18)
    window = text[search_start:target]
    for m in reversed(list(_SENTENCE_BOUNDARY.finditer(window))):
        return search_start + m.end()

    # 3. Fallback: tìm khoảng trắng gần nhất trong vùng [target*0.08, target]
    search_start = max(0, int(target * 0.08))
    space_pos = text.rfind(" ", search_start, target)
    if space_pos != -1:
        return space_pos + 1

    # 4. Cuối cùng: cắt cứng tại target (không tránh được)
    return target


# ──────────────────────────────────────────────────────────────────────────────
# CORE: phân tách Markdown thành Parent Sections
# ──────────────────────────────────────────────────────────────────────────────

def split_parent_sections(markdown_text: str) -> list[ParentSection]:
    """
    Tách chuỗi Markdown thành danh sách các ParentSection một cách ĐỘNG.
    Tự động nhận diện tiêu đề Markdown (#, ##, ###), số La Mã IEEE (I., II., III.),
    và tiêu đề in đậm (**TITLE**) mà không phụ thuộc vào danh sách từ khóa cố định.
    """
    heading_pattern = re.compile(
        r"^(?:"
        r"#{1,4}\s+([^\n]+)|"                               # Dạng 1: # Title  hoặc  ## Sub Title
        r"\*\*\s*(?:[IVXLCDM]+\.|\d+\.)?\s*([^\n\*]+)\*\*|" # Dạng 2: **I. TITLE**  hoặc  **TITLE**
        r"(?:[IVXLCDM]+\.|\d+\.)\s+([A-Z0-9\s\:\-\_]{3,})$" # Dạng 3: I. TITLE ALL CAPS
        r")",
        re.MULTILINE
    )

    matches = list(heading_pattern.finditer(markdown_text))

    # Vị trí marker "<!-- page:N -->" trong TOÀN BỘ markdown (chưa gỡ) -> map mỗi
    # section sang trang bắt đầu/kết thúc của nó (page_start/page_end).
    page_markers = [(m.start(), int(m.group(1))) for m in _PAGE_MARKER.finditer(markdown_text)]

    def _pages(start: int, end: int) -> tuple[int | None, int | None]:
        # Marker của trang kế tiếp thường nằm ở CUỐI section này (ngay trước heading
        # sau) - bỏ nó đi, nếu không page_end bị đẩy lên 1 trang so với nội dung thật.
        segment = markdown_text[start:end].rstrip()
        while True:
            trimmed = _TRAILING_PAGE_MARKER.sub("", segment).rstrip()
            if trimmed == segment:
                break
            segment = trimmed
        last_char = start + max(len(segment) - 1, 0)
        return _page_at(page_markers, start), _page_at(page_markers, last_char)

    # Fallback nếu không tìm thấy tiêu đề nào
    if not matches:
        p_start, p_end = _pages(0, len(markdown_text))
        return [ParentSection(
            section_id="sec_0",
            section_name="Full_Document",
            text=markdown_text,
            page_start=p_start,
            page_end=p_end,
        )]

    sections: list[ParentSection] = []

    # Phần Header trước tiêu đề đầu tiên (ví dụ: tên tạp chí, số trang...)
    if matches[0].start() > 0:
        header_text = markdown_text[:matches[0].start()].strip()
        if header_text:
            p_start, p_end = _pages(0, matches[0].start())
            sections.append(ParentSection(
                section_id="sec_0",
                section_name="Header",
                text=header_text,
                page_start=p_start,
                page_end=p_end,
            ))

    for i, match in enumerate(matches):
        # Lấy toàn bộ dòng tiêu đề thô, loại bỏ ký tự định dạng Markdown
        raw_heading = match.group(0).strip()
        clean_name = re.sub(r"^[#\*\_\s]+|[#\*\_\s]+$", "", raw_heading).strip()

        # Làm gọn tên section nếu tiêu đề chứa mô tả dài sau dấu "—" hoặc ":"
        for sep in ("—", "–"):
            if sep in clean_name and len(clean_name) > 40:
                clean_name = clean_name.split(sep)[0].strip()
                break
        if ":" in clean_name and len(clean_name) > 50:
            clean_name = clean_name.split(":")[0].strip()

        # Xóa lại ký tự định dạng thừa sau khi đã tách separator (vd: "Abstract_" → "Abstract")
        clean_name = re.sub(r"[#\*\_\s]+$", "", clean_name).strip()
        clean_name = re.sub(r"^[#\*\_\s]+", "", clean_name).strip()

        # Giới hạn độ dài tên section tối đa 60 ký tự
        clean_name = clean_name[:60].strip()

        start_idx = match.start()
        end_idx = matches[i + 1].start() if i + 1 < len(matches) else len(markdown_text)
        sec_text = markdown_text[start_idx:end_idx].strip()

        # Bỏ qua section có tên quá ngắn (< 3 ký tự: bắt nhầm chữ cái đơn lẻ)
        # hoặc nội dung quá ngắn (< 30 ký tự: không mang thông tin)
        if len(clean_name) < 3 or not sec_text or len(sec_text) < 30:
            continue

        p_start, p_end = _pages(start_idx, end_idx)
        sections.append(ParentSection(
            section_id=f"sec_{len(sections)}",
            section_name=clean_name or f"Section_{len(sections)}",
            text=sec_text,
            page_start=p_start,
            page_end=p_end,
        ))

    return sections


# ──────────────────────────────────────────────────────────────────────────────
# CORE: cắt Parent Sections thành Child Chunks
# ──────────────────────────────────────────────────────────────────────────────

def create_child_chunks(
    sections: list[ParentSection],
    paper_id: str,
    max_chars: int = settings.chunk_size,
    overlap_chars: int = settings.chunk_overlap,
) -> list[ChildChunk]:
    """
    Cắt từng ParentSection thành các ChildChunk nhỏ bằng kỹ thuật cửa sổ trượt
    (Sliding Window) có overlap, cắt tại ranh giới câu/đoạn thay vì giữa chừng từ.

    Trước khi cắt, gỡ bỏ marker "<!-- page:N -->" (chèn bởi parser.py) khỏi
    text của section - marker chỉ là dữ liệu nội bộ để xác định page_num, không
    phải nội dung thật, không được để lọt vào text cuối cùng đem đi embed/generate.
    """
    child_chunks: list[ChildChunk] = []
    global_chunk_idx = 0

    # Trang đang hiệu lực tính tới cuối section trước đó. Marker "<!-- page:N -->"
    # thường nằm TRƯỚC heading nên hay bị split_parent_sections() gán vào cuối
    # section liền trước - section tiếp theo (thật ra bắt đầu trên trang N) sẽ
    # không có marker nào ở offset 0. Mang trang này sang section sau để vị trí
    # 0 của nó vẫn tra được page_num. Bắt đầu là None (chưa thấy marker nào) -
    # KHÔNG mặc định 1, vì marker đầu tiên có thể là trang 2+ (vd bỏ trang bìa),
    # và tài liệu không có marker nào thì page_num phải giữ None trung thực.
    current_page: int | None = None

    for sec in sections:
        text, own_breakpoints = _strip_page_markers(sec.text)
        breakpoints = own_breakpoints
        if not breakpoints or breakpoints[0][0] != 0:
            breakpoints = [(0, current_page), *breakpoints]
        # Cập nhật theo marker THẬT của section này (không tính mốc giả vừa chèn)
        if own_breakpoints:
            current_page = own_breakpoints[-1][1]
        if not text:
            continue

        # Section ngắn hơn max_chars: giữ nguyên làm 1 chunk duy nhất
        if len(text) <= max_chars:
            child_chunks.append(ChildChunk(
                chunk_id=f"{paper_id}_chk_{global_chunk_idx}",
                parent_section_id=sec.section_id,
                parent_section_name=sec.section_name,
                paper_id=paper_id,
                text=text,
                is_table=_is_table_chunk(text),
                page_num=_page_at(breakpoints, 0),
                char_start=0,
                char_end=len(text),
            ))
            global_chunk_idx += 1
            continue

        # Sliding Window: cắt tại ranh giới tự nhiên (câu/đoạn), không cắt giữa từ
        start = 0
        while start < len(text):
            end = _find_split_point(text, start + max_chars)

            # Đảm bảo không bị vòng lặp vô hạn khi không tìm được ranh giới
            if end <= start:
                end = start + max_chars

            raw = text[start:end]
            lstripped = raw.lstrip()
            leading_ws = len(raw) - len(lstripped)
            chunk_str = lstripped.rstrip()

            if chunk_str:
                chunk_start = start + leading_ws
                child_chunks.append(ChildChunk(
                    chunk_id=f"{paper_id}_chk_{global_chunk_idx}",
                    parent_section_id=sec.section_id,
                    parent_section_name=sec.section_name,
                    paper_id=paper_id,
                    text=chunk_str,
                    is_table=_is_table_chunk(chunk_str),
                    page_num=_page_at(breakpoints, chunk_start),
                    char_start=chunk_start,
                    char_end=chunk_start + len(chunk_str),
                ))
                global_chunk_idx += 1

            # Bước tiến: lùi lại overlap_chars từ vị trí kết thúc
            next_start = end - overlap_chars
            if next_start <= start:
                next_start = end  # tránh vòng lặp vô hạn
            else:
                # Snap next_start tiến về ranh giới từ gần nhất (không bắt đầu giữa chừng 1 từ)
                while next_start < len(text) and not text[next_start].isspace():
                    next_start += 1
                # Bỏ qua khoảng trắng đầu
                while next_start < len(text) and text[next_start].isspace():
                    next_start += 1
            start = next_start

    return child_chunks


# ──────────────────────────────────────────────────────────────────────────────
# PIPELINE WRAPPER
# ──────────────────────────────────────────────────────────────────────────────

# Do 2026-12-16 tren 4 bai that (Attention, CRAG, DPR, CortexODE): 366-396 ky tu chu tho
# cho moi doan that. Thap hon nhieu so voi buoc truot ly thuyet 650 (800 - 150) vi chunker
# cat o ranh gioi doan/cau va bat dau lai o moi muc. Lay 360 (hoi thap) -> uoc luong
# nghieng ve DU, an toan hon cho nguong chan. Doi chunk_size/overlap thi do lai.
CHARS_PER_CHUNK_OBSERVED = 360


def estimate_chunk_count(pdf_bytes: bytes) -> tuple[int, int] | None:
    """Uoc luong NHANH (so trang, so doan) tu chu tho cua PDF - khong tach that.

    Dung truoc khi giu luot de chan bai qua dai (Vercel cat o 300 s). So ky tu
    chu tho (pymupdf get_text, ~0.01 s/trang) / CHARS_PER_CHUNK_OBSERVED. Khong
    mo duoc PDF -> None (khong chan som; job xu ly nhu truoc: parser that bai ->
    failed + hoan luot).
    """
    import math

    import pymupdf

    try:
        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    except Exception:
        return None
    try:
        pages = doc.page_count
        chars = sum(len(page.get_text().strip()) for page in doc)
    finally:
        doc.close()
    return pages, math.ceil(chars / CHARS_PER_CHUNK_OBSERVED)


def process_paper_ingestion(
    pdf_path: str | Path,
    paper_id: str = "sample_paper",
) -> tuple[list[ParentSection], list[ChildChunk]]:
    """
    Chạy toàn bộ pipeline Ingestion:
        Parser -> Section Splitter -> Child Chunker
    """
    from app.ingestion.parser import parse_pdf_to_markdown

    md_text = parse_pdf_to_markdown(pdf_path)
    parent_sections = split_parent_sections(md_text)
    child_chunks = create_child_chunks(parent_sections, paper_id=paper_id)

    print("\n" + "=" * 60)
    print(f"[BAO CAO INGESTION] paper_id = {paper_id}")
    print("=" * 60)
    print(f"  - So Parent Sections : {len(parent_sections)}")
    print(f"  - So Child Chunks    : {len(child_chunks)}")
    print("\n  Danh sach Sections:")
    for s in parent_sections:
        table_flag = " [TABLE]" if any(c.is_table for c in child_chunks if c.parent_section_id == s.section_id) else ""
        print(f"   [{s.section_id}] {s.section_name} — {len(s.text)} ky tu{table_flag}")
    print("=" * 60)

    return parent_sections, child_chunks


# ──────────────────────────────────────────────────────────────────────────────
# CHUNK SERIALIZATION: lưu / load chunks xuống ổ D
# Để các module sau (BM25, Vector Store...) tái sử dụng mà không cần parse lại PDF
# ──────────────────────────────────────────────────────────────────────────────

def save_chunks_to_file(chunks: list[ChildChunk], paper_id: str) -> Path:
    """
    Lưu danh sách ChildChunk xuống file JSON trên ổ D.

    Args:
        chunks: Danh sách ChildChunk cần lưu.
        paper_id: ID bài báo, dùng làm tên file.

    Returns:
        Path: Đường dẫn tới file JSON vừa lưu.
    """
    import json

    chunks_dir = settings.data_dir / "chunks_cache"
    chunks_dir.mkdir(parents=True, exist_ok=True)

    out_path = chunks_dir / f"{paper_id}_chunks.json"
    data = [
        {
            "chunk_id": c.chunk_id,
            "parent_section_id": c.parent_section_id,
            "parent_section_name": c.parent_section_name,
            "paper_id": c.paper_id,
            "text": c.text,
            "is_table": c.is_table,
        }
        for c in chunks
    ]
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    print(f"[SUCCESS] Luu {len(chunks)} chunks xuong: {out_path}", flush=True)
    return out_path


def load_chunks_from_file(paper_id: str) -> list[ChildChunk] | None:
    """
    Load danh sách ChildChunk từ file JSON trên ổ D.

    Args:
        paper_id: ID bài báo cần load.

    Returns:
        list[ChildChunk] nếu file tồn tại, None nếu chưa có.
    """
    import json

    out_path = settings.data_dir / "chunks_cache" / f"{paper_id}_chunks.json"
    if not out_path.exists():
        return None

    with open(out_path, encoding="utf-8") as f:
        data = json.load(f)

    chunks = [
        ChildChunk(
            chunk_id=item["chunk_id"],
            parent_section_id=item["parent_section_id"],
            parent_section_name=item["parent_section_name"],
            paper_id=item["paper_id"],
            text=item["text"],
            is_table=item["is_table"],
        )
        for item in data
    ]
    print(f"[SUCCESS] Load {len(chunks)} chunks tu cache: {out_path}", flush=True)
    return chunks


# ──────────────────────────────────────────────────────────────────────────────
# ENTRY POINT (chạy trực tiếp để test)
# ──────────────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    sample_pdfs = list(settings.data_dir.glob("*.pdf"))

    if not sample_pdfs:
        print(f"[NOTICE] Chua co file PDF nao trong: {settings.data_dir}")
        print("         Hay chep 1 file PDF bai bao vao thu muc nay de test.")
    else:
        PAPER_ID = "test_cortex_ode"

        sections, chunks = process_paper_ingestion(
            sample_pdfs[0],
            paper_id=PAPER_ID
        )

        if chunks:
            # Lưu chunks cache xuống ổ D để các module sau (BM25, Vector Store)
            # tái sử dụng mà không cần parse lại PDF
            save_chunks_to_file(chunks, paper_id=PAPER_ID)

            first = chunks[0]
            print("\n[XEM TRUOC CHILD CHUNK DAU TIEN]")
            print(f"  Chunk ID  : {first.chunk_id}")
            print(f"  Section   : {first.parent_section_name}")
            print(f"  Is Table  : {first.is_table}")
            print(f"  Do dai    : {len(first.text)} ky tu")
            print(f"  Noi dung  :\n{first.text[:400]}")
            print("  ...")

            # Kiem tra: dam bao khong co chunk nao bi cat giua tu
            mid = chunks[len(chunks) // 2]
            print(f"\n[KIEM TRA CHUNK GIUA (idx={len(chunks)//2})]")
            print(f"  Bat dau bang: '{mid.text[:60]}'")
            print(f"  Ket thuc bang: '...{mid.text[-60:]}'")
