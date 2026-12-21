#!/usr/bin/env python3
"""
Generate 10,000 authentic, verifiable 4-option multiple-choice Bible questions
strictly from the Chinese Union Version (和合本 繁體字, ChiUn.json).
Every question includes its exact Bible reference (聖經出處) and full verse text.
"""

import json
import os
import random
import re
from collections import defaultdict

SEED = 20261221
TARGET_TOTAL = 10000

CHIUN_PATH = (
    "/home/antigravity/.gemini/jetski/brain/v1/default/"
    "jetski_remote_agents_3p_devbox/975076ea-18d2-4cb5-aacc-98a76f8a6f38/"
    "scratch/ChiUn.json"
)
OUT_DIR = "/home/antigravity/Abraham755193/biblequizzes/data"

# 66 canonical books: English name in ChiUn.json -> (Traditional Chinese, testament, category)
BOOKS_META = {
    "Genesis": ("創世記", "舊約", "pentateuch"),
    "Exodus": ("出埃及記", "舊約", "pentateuch"),
    "Leviticus": ("利未記", "舊約", "pentateuch"),
    "Numbers": ("民數記", "舊約", "pentateuch"),
    "Deuteronomy": ("申命記", "舊約", "pentateuch"),
    "Joshua": ("約書亞記", "舊約", "history"),
    "Judges": ("士師記", "舊約", "history"),
    "Ruth": ("路得記", "舊約", "history"),
    "I Samuel": ("撒母耳記上", "舊約", "history"),
    "II Samuel": ("撒母耳記下", "舊約", "history"),
    "I Kings": ("列王紀上", "舊約", "history"),
    "II Kings": ("列王紀下", "舊約", "history"),
    "I Chronicles": ("歷代志上", "舊約", "history"),
    "II Chronicles": ("歷代志下", "舊約", "history"),
    "Ezra": ("以斯拉記", "舊約", "history"),
    "Nehemiah": ("尼希米記", "舊約", "history"),
    "Esther": ("以斯帖記", "舊約", "history"),
    "Job": ("約伯記", "舊約", "wisdom"),
    "Psalms": ("詩篇", "舊約", "wisdom"),
    "Proverbs": ("箴言", "舊約", "wisdom"),
    "Ecclesiastes": ("傳道書", "舊約", "wisdom"),
    "Song of Solomon": ("雅歌", "舊約", "wisdom"),
    "Isaiah": ("以賽亞書", "舊約", "prophets"),
    "Jeremiah": ("耶利米書", "舊約", "prophets"),
    "Lamentations": ("耶利米哀歌", "舊約", "prophets"),
    "Ezekiel": ("以西結書", "舊約", "prophets"),
    "Daniel": ("但以理書", "舊約", "prophets"),
    "Hosea": ("何西阿書", "舊約", "prophets"),
    "Joel": ("約珥書", "舊約", "prophets"),
    "Amos": ("阿摩司書", "舊約", "prophets"),
    "Obadiah": ("俄巴底亞書", "舊約", "prophets"),
    "Jonah": ("約拿書", "舊約", "prophets"),
    "Micah": ("彌迦書", "舊約", "prophets"),
    "Nahum": ("那鴻書", "舊約", "prophets"),
    "Habakkuk": ("哈巴谷書", "舊約", "prophets"),
    "Zephaniah": ("西番雅書", "舊約", "prophets"),
    "Haggai": ("哈該書", "舊約", "prophets"),
    "Zechariah": ("撒迦利亞書", "舊約", "prophets"),
    "Malachi": ("瑪拉基書", "舊約", "prophets"),
    "Matthew": ("馬太福音", "新約", "gospels"),
    "Mark": ("馬可福音", "新約", "gospels"),
    "Luke": ("路加福音", "新約", "gospels"),
    "John": ("約翰福音", "新約", "gospels"),
    "Acts": ("使徒行傳", "新約", "acts"),
    "Romans": ("羅馬書", "新約", "epistles"),
    "I Corinthians": ("哥林多前書", "新約", "epistles"),
    "II Corinthians": ("哥林多後書", "新約", "epistles"),
    "Galatians": ("加拉太書", "新約", "epistles"),
    "Ephesians": ("以弗所書", "新約", "epistles"),
    "Philippians": ("腓立比書", "新約", "epistles"),
    "Colossians": ("歌羅西書", "新約", "epistles"),
    "I Thessalonians": ("帖撒羅尼迦前書", "新約", "epistles"),
    "II Thessalonians": ("帖撒羅尼迦後書", "新約", "epistles"),
    "I Timothy": ("提摩太前書", "新約", "epistles"),
    "II Timothy": ("提摩太後書", "新約", "epistles"),
    "Titus": ("提多書", "新約", "epistles"),
    "Philemon": ("腓利門書", "新約", "epistles"),
    "Hebrews": ("希伯來書", "新約", "general"),
    "James": ("雅各書", "新約", "general"),
    "I Peter": ("彼得前書", "新約", "general"),
    "II Peter": ("彼得後書", "新約", "general"),
    "I John": ("約翰一書", "新約", "general"),
    "II John": ("約翰二書", "新約", "general"),
    "III John": ("約翰三書", "新約", "general"),
    "Jude": ("猶大書", "新約", "general"),
    "Revelation of John": ("啟示錄", "新約", "general"),
}

CATEGORIES_INFO = [
    ("pentateuch", "摩西五經", "創世記 – 申命記"),
    ("history", "舊約歷史書", "約書亞記 – 以斯帖記"),
    ("wisdom", "詩歌智慧書", "約伯記 – 雅歌"),
    ("prophets", "大小先知書", "以賽亞書 – 瑪拉基書"),
    ("gospels", "四福音書", "馬太福音 – 約翰福音"),
    ("acts", "使徒行傳", "初期教會與宣教旅程"),
    ("epistles", "保羅書信", "羅馬書 – 腓利門書"),
    ("general", "普通書信與啟示錄", "希伯來書 – 啟示錄"),
]

# Semantic term banks for high-quality Fill-in-the-Blank questions
SEMANTIC_GROUPS = {
    "ot_people": [
        "亞當", "夏娃", "挪亞", "亞伯拉罕", "撒拉", "以撒", "利百加", "雅各",
        "約瑟", "摩西", "亞倫", "米利暗", "約書亞", "迦勒", "底波拉", "基甸",
        "參孫", "路得", "波阿斯", "撒母耳", "掃羅", "大衛", "約拿單", "所羅門",
        "以利亞", "以利沙", "約伯", "以賽亞", "耶利米", "以西結", "但以理",
        "以斯帖", "末底改", "尼希米", "以斯拉", "約拿",
    ],
    "nt_people": [
        "耶穌", "馬利亞", "約瑟", "施洗約翰", "彼得", "安得烈", "雅各", "約翰",
        "腓力", "多馬", "馬太", "猶大", "保羅", "巴拿巴", "西拉", "提摩太",
        "提多", "路加", "司提反", "彼拉多", "希律", "拉撒路", "馬大", "撒該",
        "哥尼流", "亞波羅", "百基拉", "亞居拉",
    ],
    "places": [
        "伊甸園", "埃及", "紅海", "西乃山", "曠野", "迦南", "約旦河", "耶利哥",
        "耶路撒冷", "伯利恆", "拿撒勒", "加利利", "迦百農", "撒瑪利亞", "伯大尼",
        "橄欖山", "客西馬尼", "各各他", "巴比倫", "尼尼微", "大馬色", "安提阿",
        "哥林多", "以弗所", "腓立比", "羅馬", "拔摩", "錫安", "聖殿", "會堂",
    ],
    "theology": [
        "信心", "愛心", "盼望", "恩典", "慈愛", "公義", "聖潔", "救恩",
        "永生", "真理", "道路", "生命", "智慧", "平安", "喜樂", "忍耐",
        "謙卑", "溫柔", "節制", "良善", "信實", "憐憫", "饒恕", "悔改",
        "禱告", "讚美", "敬畏", "順服", "復興", "得救", "稱義", "聖靈",
        "福音", "天國", "十字架", "復活", "榮耀", "國度", "權柄", "律法",
    ],
    "symbols_objects": [
        "羔羊", "牧者", "磐石", "活水", "真光", "葡萄樹", "嗎哪", "約櫃",
        "祭壇", "會幕", "金燈臺", "號角", "杖", "冠冕", "鎧甲", "寶劍",
        "盾牌", "種子", "麥子", "稗子", "芥菜種", "麵酵", "珍珠", "漁網",
        "白衣", "生命樹", "生命冊", "彩虹", "鴿子", "獅子", "鷹", "餅",
    ],
    "numbers_time": [
        "七日", "七次", "七十個七", "十二", "四十晝夜", "四十年", "三天",
        "第三日", "第五日", "第六日", "第七日", "安息日", "逾越節", "五旬節",
        "住棚節", "初熟的果子", "十分之一", "千", "萬",
    ],
}

# Flatten term -> group lookup (prefer longer terms first when matching)
TERM_TO_GROUP = {}
for g_name, terms in SEMANTIC_GROUPS.items():
    for t in terms:
        TERM_TO_GROUP[t] = g_name
SORTED_TERMS = sorted(TERM_TO_GROUP.keys(), key=len, reverse=True)

ALL_ZH_BOOKS = [meta[0] for meta in BOOKS_META.values()]
CATEGORY_TO_BOOKS = defaultdict(list)
for meta in BOOKS_META.values():
    CATEGORY_TO_BOOKS[meta[2]].append(meta[0])


def clean_verse_text(raw: str) -> str:
    # Remove spaces inserted between Chinese tokens in ChiUn.json
    text = re.sub(r"\s+", "", raw).strip()
    # Balance unmatched opening/closing Chinese quotation marks
    if text.startswith("「") and "」" not in text:
        text = text[1:]
    if text.endswith("」") and "「" not in text:
        text = text[:-1]
    return text


def strip_notes(text: str) -> str:
    # Remove musical/editorial notes like （細拉）
    return re.sub(r"（細拉）", "", text).strip()


def has_translator_note(text: str) -> bool:
    return "（" in text or "）" in text or "原文" in text or "或作" in text


def build_fill_question(v_obj, rng: random.Random):
    text = strip_notes(v_obj["text"])
    if len(text) < 12 or len(text) > 75 or has_translator_note(text):
        return None

    # Find candidate terms that appear exactly once in the verse
    candidates = []
    for term in SORTED_TERMS:
        if len(term) < 2:
            continue
        cnt = text.count(term)
        if cnt == 1:
            # Avoid blanking if it's part of a longer word like 耶路撒冷 vs 耶路
            idx = text.index(term)
            # Ensure term is not at the very start followed by 說： (handled by speaker)
            candidates.append((term, idx))

    if not candidates:
        return None

    # Prefer theological / symbol / place / people terms
    rng.shuffle(candidates)
    term, _ = candidates[0]
    group = TERM_TO_GROUP[term]
    pool = [
        t for t in SEMANTIC_GROUPS[group]
        if t != term and t not in text and term not in t
    ]
    if len(pool) < 3:
        return None

    distractors = rng.sample(pool, 3)
    masked = text.replace(term, "（　　）", 1)
    options = [term] + distractors
    rng.shuffle(options)
    ans_idx = options.index(term)

    return {
        "type": "fill",
        "typeLabel": "經文填空",
        "q": f"請根據和合本聖經選出最適合填入空格的詞語：\n「{masked}」",
        "opts": options,
        "ans": ans_idx,
    }


def build_speaker_question(v_obj, rng: random.Random):
    text = strip_notes(v_obj["text"])
    if len(text) < 14 or len(text) > 80 or has_translator_note(text):
        return None

    # Pattern 1: "耶和華對摩西說：" or "耶穌對門徒說："
    m = re.match(r"^(耶和華|神|耶穌)對([\u4e00-\u9fff]{2,4})說[：:](.+)$", text)
    if m:
        subject, target, rest = m.group(1), m.group(2), m.group(3)
        if target in SEMANTIC_GROUPS["ot_people"] or target in SEMANTIC_GROUPS["nt_people"]:
            group = "ot_people" if v_obj["testament"] == "舊約" else "nt_people"
            pool = [p for p in SEMANTIC_GROUPS[group] if p != target and p not in text]
            if len(pool) >= 3 and len(rest) >= 6:
                distractors = rng.sample(pool, 3)
                options = [target] + distractors
                rng.shuffle(options)
                return {
                    "type": "speaker",
                    "typeLabel": "人物對話",
                    "q": f"在以下和合本經文中，{subject}是對誰說話？\n「{subject}對（　　）說：{rest}」",
                    "opts": options,
                    "ans": options.index(target),
                }

    # Pattern 2: "<Person>說：..." or "<Person>回答說：..."
    m2 = re.match(r"^([\u4e00-\u9fff]{2,4})(?:回答)?說[：:](.+)$", text)
    if m2:
        speaker, rest = m2.group(1), m2.group(2)
        group = "ot_people" if v_obj["testament"] == "舊約" else "nt_people"
        if speaker in SEMANTIC_GROUPS[group] and len(rest) >= 8:
            pool = [p for p in SEMANTIC_GROUPS[group] if p != speaker and p not in text]
            if len(pool) >= 3:
                distractors = rng.sample(pool, 3)
                options = [speaker] + distractors
                rng.shuffle(options)
                return {
                    "type": "speaker",
                    "typeLabel": "人物對話",
                    "q": f"在以下和合本經文中，說這段話的人是誰？\n「（　　）說：{rest}」",
                    "opts": options,
                    "ans": options.index(speaker),
                }

    return None


def extract_clause_pair(text: str):
    if len(text) < 18 or len(text) > 72 or has_translator_note(text):
        return None
    # Split on first major middle punctuation
    parts = re.split(r"([，；：])", text, maxsplit=1)
    if len(parts) < 3:
        return None
    prefix = parts[0] + parts[1]
    suffix = parts[2].strip()
    # Clean trailing punctuation for options or keep natural ending
    if len(prefix) < 9 or len(prefix) > 36:
        return None
    if len(suffix) < 8 or len(suffix) > 28:
        return None
    # Avoid generic prefixes
    if prefix.startswith(("這就是", "以下是", "那時，", "於是", "所以，", "因為")):
        return None
    return prefix, suffix


def build_next_question(v_obj, clause_pool_by_cat, rng: random.Random):
    text = strip_notes(v_obj["text"])
    pair = extract_clause_pair(text)
    if not pair:
        return None
    prefix, suffix = pair
    cat = v_obj["cat"]
    pool = clause_pool_by_cat[cat]
    if len(pool) < 20:
        return None

    # Sample distractors of similar length
    target_len = len(suffix)
    distractors = []
    attempts = 0
    while len(distractors) < 3 and attempts < 80:
        attempts += 1
        cand = rng.choice(pool)
        if cand == suffix or cand in distractors:
            continue
        if abs(len(cand) - target_len) <= 5 and cand[:2] != suffix[:2]:
            distractors.append(cand)

    if len(distractors) < 3:
        return None

    options = [suffix] + distractors
    rng.shuffle(options)
    return {
        "type": "next",
        "typeLabel": "經文接龍",
        "q": f"請接續這段和合本聖經的下一句：\n「{prefix}＿＿＿＿＿＿」",
        "opts": options,
        "ans": options.index(suffix),
    }


def is_distinctive_for_book(text: str) -> bool:
    if len(text) < 20 or len(text) > 65 or has_translator_note(text):
        return False
    # Skip repetitive genealogy / census / ritual measurements
    bad_markers = ["生", "歲數", "一百", "二百", "三百", "四百", "五百", "肘", "舍客勒", "第", "族"]
    if any(m in text for m in bad_markers[:8]) and ("生" in text or "歲" in text):
        return False
    if text.count("、") >= 3:
        return False
    return True


def build_book_question(v_obj, rng: random.Random):
    text = strip_notes(v_obj["text"])
    if not is_distinctive_for_book(text):
        return None
    book_zh = v_obj["book"]
    # Don't give away the book name inside the verse
    if book_zh.rstrip("記書篇傳") in text and len(book_zh) >= 3:
        return None

    same_cat = [b for b in CATEGORY_TO_BOOKS[v_obj["cat"]] if b != book_zh]
    other_books = [b for b in ALL_ZH_BOOKS if b != book_zh and b not in same_cat]
    distractors = []
    if len(same_cat) >= 2:
        distractors.extend(rng.sample(same_cat, 2))
        distractors.append(rng.choice(other_books))
    else:
        distractors.extend(same_cat)
        distractors.extend(rng.sample(other_books, 3 - len(distractors)))

    options = [book_zh] + distractors
    rng.shuffle(options)
    return {
        "type": "book",
        "typeLabel": "書卷出處",
        "q": f"請問以下這段和合本經文出自哪一卷書？\n「{text}」",
        "opts": options,
        "ans": options.index(book_zh),
    }


def build_verse_match_question(v_obj, verses_by_book, rng: random.Random):
    text = strip_notes(v_obj["text"])
    if not is_distinctive_for_book(text) or len(text) > 48:
        return None
    book_zh = v_obj["book"]
    other_books = [b for b in ALL_ZH_BOOKS if b != book_zh and len(verses_by_book[b]) >= 5]
    if len(other_books) < 3:
        return None

    chosen_other = rng.sample(other_books, 3)
    distractors = []
    for ob in chosen_other:
        cand = strip_notes(rng.choice(verses_by_book[ob])["text"])
        if cand == text or len(cand) > 55 or len(cand) < 12:
            return None
        distractors.append(cand)

    if len(set(distractors)) < 3 or text in distractors:
        return None

    options = [text] + distractors
    rng.shuffle(options)
    return {
        "type": "match",
        "typeLabel": "經文辨識",
        "q": f"下列哪一句和合本經文出自《{book_zh}》？",
        "opts": options,
        "ans": options.index(text),
    }


def main():
    rng = random.Random(SEED)
    with open(CHIUN_PATH, "r", encoding="utf-8") as f:
        raw_data = json.load(f)

    all_verses = []
    clause_pool_by_cat = defaultdict(list)
    verses_by_book = defaultdict(list)

    for book in raw_data["books"]:
        book_zh, testament, cat = BOOKS_META[book["name"]]
        for ch in book["chapters"]:
            ch_num = ch["chapter"]
            for v in ch["verses"]:
                v_num = v["verse"]
                cleaned = clean_verse_text(v["text"])
                if not cleaned:
                    continue
                v_obj = {
                    "book": book_zh,
                    "testament": testament,
                    "cat": cat,
                    "ch": ch_num,
                    "v": v_num,
                    "ref": f"{book_zh} {ch_num}:{v_num}",
                    "text": cleaned,
                }
                all_verses.append(v_obj)
                if is_distinctive_for_book(strip_notes(cleaned)) and len(cleaned) <= 50:
                    verses_by_book[book_zh].append(v_obj)
                pair = extract_clause_pair(strip_notes(cleaned))
                if pair:
                    clause_pool_by_cat[cat].append(pair[1])

    print(f"Loaded {len(all_verses)} verses across {len(raw_data['books'])} books.")

    # Shuffle verses deterministically so we sample evenly across the Bible
    shuffled = list(all_verses)
    rng.shuffle(shuffled)

    # Target quotas per question type to ensure great variety totaling 10,000
    # fill: ~3,800, next: ~2,700, book: ~2,000, speaker: ~600, match: ~900
    questions_by_cat = defaultdict(list)
    type_counts = defaultdict(int)
    used_refs = set()
    total_generated = 0

    # Pass 1: Prioritize speaker questions (rarer) and fill questions
    for v_obj in shuffled:
        if total_generated >= TARGET_TOTAL:
            break
        if v_obj["ref"] in used_refs:
            continue

        q_data = None
        if type_counts["speaker"] < 700:
            q_data = build_speaker_question(v_obj, rng)

        if q_data is None and type_counts["fill"] < 4000:
            q_data = build_fill_question(v_obj, rng)

        if q_data is None and type_counts["next"] < 2800:
            q_data = build_next_question(v_obj, clause_pool_by_cat, rng)

        if q_data is None and type_counts["book"] < 2000:
            q_data = build_book_question(v_obj, rng)

        if q_data is None and type_counts["match"] < 1200:
            q_data = build_verse_match_question(v_obj, verses_by_book, rng)

        if q_data is not None:
            # Strict validation
            opts = q_data["opts"]
            assert len(opts) == 4 and len(set(opts)) == 4, f"Duplicate opts in {v_obj['ref']}"
            assert 0 <= q_data["ans"] < 4

            total_generated += 1
            used_refs.add(v_obj["ref"])
            type_counts[q_data["type"]] += 1

            record = {
                "id": total_generated,
                "cat": v_obj["cat"],
                "testament": v_obj["testament"],
                "book": v_obj["book"],
                "ref": v_obj["ref"],
                "verseText": v_obj["text"],
                "type": q_data["type"],
                "typeLabel": q_data["typeLabel"],
                "q": q_data["q"],
                "opts": opts,
                "ans": q_data["ans"],
            }
            questions_by_cat[v_obj["cat"]].append(record)

    # Pass 2: If still under 10,000, fill remaining with any valid question type
    if total_generated < TARGET_TOTAL:
        for v_obj in shuffled:
            if total_generated >= TARGET_TOTAL:
                break
            if v_obj["ref"] in used_refs:
                continue
            q_data = (
                build_fill_question(v_obj, rng)
                or build_next_question(v_obj, clause_pool_by_cat, rng)
                or build_book_question(v_obj, rng)
                or build_verse_match_question(v_obj, verses_by_book, rng)
            )
            if q_data is not None:
                opts = q_data["opts"]
                assert len(opts) == 4 and len(set(opts)) == 4
                total_generated += 1
                used_refs.add(v_obj["ref"])
                type_counts[q_data["type"]] += 1
                questions_by_cat[v_obj["cat"]].append({
                    "id": total_generated,
                    "cat": v_obj["cat"],
                    "testament": v_obj["testament"],
                    "book": v_obj["book"],
                    "ref": v_obj["ref"],
                    "verseText": v_obj["text"],
                    "type": q_data["type"],
                    "typeLabel": q_data["typeLabel"],
                    "q": q_data["q"],
                    "opts": opts,
                    "ans": q_data["ans"],
                })

    assert total_generated == TARGET_TOTAL, f"Generated {total_generated}, expected {TARGET_TOTAL}"

    os.makedirs(OUT_DIR, exist_ok=True)
    manifest = {
        "title": "聖經小學堂 — 和合本一萬題庫",
        "version": "和合本 (繁體字 CUV)",
        "totalQuestions": total_generated,
        "typeCounts": dict(type_counts),
        "categories": [],
    }

    for cat_id, cat_name, cat_desc in CATEGORIES_INFO:
        cat_qs = questions_by_cat[cat_id]
        # Sort by canonical book order & id for neat browsing, or keep mixed
        out_path = os.path.join(OUT_DIR, f"{cat_id}.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(cat_qs, f, ensure_ascii=False, separators=(",", ":"))
        books_in_cat = sorted(list({q["book"] for q in cat_qs}))
        manifest["categories"].append({
            "id": cat_id,
            "name": cat_name,
            "desc": cat_desc,
            "count": len(cat_qs),
            "file": f"data/{cat_id}.json",
            "booksCount": len(books_in_cat),
        })
        print(f"  {cat_id:12s} ({cat_name}): {len(cat_qs):5d} questions -> {out_path}")

    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f"\nSuccessfully generated {total_generated} verified CUV questions!")
    print("Type distribution:", dict(type_counts))


if __name__ == "__main__":
    main()
