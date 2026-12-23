#!/usr/bin/env python3
"""
Generate 10,000 authentic, verifiable 4-option multiple-choice Bible questions
strictly from the Chinese Union Version (和合本 繁體字, ChiUn.json).
Includes 3 difficulty levels: easy (低級), medium (中級), hard (高級),
including curated foundational Bible trivia (e.g., Jesus's parents, birthplace).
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

# Curated foundational / beginner-friendly Bible questions (all verified against ChiUn.json refs)
# Format: (ref, question, [correct, d1, d2, d3])
CURATED_EASY = [
    ("馬太福音 1:18", "耶穌的母親叫什麼名字？", ["馬利亞", "撒拉", "利百加", "馬大"]),
    ("馬太福音 1:16", "耶穌在世上的父親（馬利亞的丈夫）叫什麼名字？", ["約瑟", "彼得", "撒迦利亞", "亞伯拉罕"]),
    ("馬太福音 2:1", "耶穌是在哪一個地方出生的？", ["伯利恆", "拿撒勒", "耶路撒冷", "迦百農"]),
    ("馬太福音 2:23", "耶穌從小在哪一個城長大？", ["拿撒勒", "伯利恆", "大馬色", "耶利哥"]),
    ("路加福音 2:7", "耶穌出生後，馬利亞用布包起來，把他放在哪裡？", ["馬槽裡", "王宮裡", "聖殿裡", "船艙裡"]),
    ("馬太福音 2:11", "東方的博士看見小孩子耶穌和馬利亞，俯伏拜他，並獻上黃金、乳香和什麼？", ["沒藥", "白銀", "珍珠", "橄欖油"]),
    ("馬太福音 3:13", "耶穌來到約旦河，為要受誰的洗？", ["約翰（施洗約翰）", "彼得", "摩西", "保羅"]),
    ("馬太福音 3:16", "耶穌受洗從水裡上來時，神的靈彷彿什麼降在他身上？", ["鴿子", "老鷹", "獅子", "羔羊"]),
    ("馬太福音 10:1", "耶穌總共選召了幾位使徒（門徒）？", ["十二個", "七個", "十個", "四十個"]),
    ("約翰福音 2:11", "耶穌在加利利迦拿的婚宴上，行的頭一件神蹟是把水變成什麼？", ["酒", "油", "奶", "蜜"]),
    ("馬太福音 14:21", "耶穌用五餅二魚，除了婦女和孩子，一共餵飽了多少人？", ["約五千人", "約五百人", "約一千人", "約七十人"]),
    ("馬太福音 26:15", "哪一個門徒為了三十塊錢出賣了耶穌？", ["加略人猶大", "彼得", "多馬", "馬太"]),
    ("馬太福音 26:75", "雞叫以前，哪一個門徒三次不認耶穌？", ["彼得", "約翰", "雅各", "安得烈"]),
    ("約翰福音 19:17", "耶穌背著十字架出來，到了一個名叫什麼的地方（意思是髑髏地）？", ["各各他", "客西馬尼", "西乃山", "橄欖山"]),
    ("哥林多前書 15:4", "耶穌被釘十字架埋葬後，照聖經所說第幾天復活了？", ["第三天", "第七天", "第四十天", "第二天"]),
    ("約翰福音 3:16", "「神愛世人，甚至將他的獨生子賜給他們」出自哪一卷書？", ["約翰福音", "創世記", "詩篇", "啟示錄"]),
    ("創世記 1:1", "聖經的第一卷書是什麼？", ["創世記", "出埃及記", "馬太福音", "詩篇"]),
    ("創世記 1:31", "神看著一切所造的都甚好，神總共用了幾天創造天地萬物（第七日安息）？", ["六日", "三日", "十日", "四十日"]),
    ("創世記 2:7", "耶和華神用地上的塵土造的第一個人叫什麼名字？", ["亞當", "挪亞", "亞伯拉罕", "大衛"]),
    ("創世記 3:20", "亞當給他妻子起名叫什麼，因為她是眾生之母？", ["夏娃", "撒拉", "利百加", "路得"]),
    ("創世記 4:8", "亞當的兩個兒子中，哪一位在田間殺了自己的弟弟亞伯？", ["該隱", "塞特", "以諾", "拉麥"]),
    ("創世記 6:14", "神吩咐誰用歌斐木造一隻方舟，以躲避洪水？", ["挪亞", "亞伯拉罕", "摩西", "大衛"]),
    ("創世記 8:11", "挪亞放出鴿子，到了晚上鴿子嘴裡叼著什麼葉子回來？", ["橄欖葉子", "無花果葉", "葡萄葉", "香柏木葉"]),
    ("創世記 9:13", "神在雲彩中放了什麼，作為與地立約不再用洪水毀滅的記號？", ["虹（彩虹）", "星辰", "閃電", "白雲"]),
    ("創世記 15:5", "神應許亞伯拉罕，他的後裔將會像什麼一樣多？", ["天上的星", "樹上的葉", "河裡的魚", "山上的羊"]),
    ("創世記 21:3", "亞伯拉罕和撒拉年老時所生的兒子叫什麼名字？", ["以撒", "雅各", "約瑟", "以實瑪利"]),
    ("創世記 37:3", "以色列（雅各）最疼愛哪一個兒子，為他做了一件彩衣？", ["約瑟", "流便", "猶大", "便雅憫"]),
    ("創世記 41:41", "約瑟解了法老的夢之後，被法老派去治理哪一個國家？", ["埃及全地", "巴比倫", "亞述", "波斯"]),
    ("出埃及記 2:10", "誰在嬰兒時被放在蒲草箱裡，後來被法老的女兒收養並取名？", ["摩西", "亞倫", "約書亞", "撒母耳"]),
    ("出埃及記 3:2", "摩西在何烈山看見荊棘被火燒著，卻沒有燒毀，是誰向他顯現？", ["耶和華的使者", "法老的軍隊", "巴蘭的驢", "大衛王"]),
    ("出埃及記 14:21", "摩西向海伸杖，神使哪一片海的水分開，讓以色列人走乾地過去？", ["紅海", "加利利海", "死海", "地中海"]),
    ("出埃及記 16:15", "以色列人在曠野沒有食物時，神從天降下像白霜一樣的食物叫什麼？", ["嗎哪", "無酵餅", "葡萄乾", "蜂蜜"]),
    ("出埃及記 34:28", "神在西乃山頒布給摩西的誡命（十誡）一共有幾條？", ["十條", "十二條", "七條", "五條"]),
    ("約書亞記 6:15", "約書亞帶領以色列人繞耶利哥城，第七日繞城幾次後城牆就倒塌了？", ["七次", "三次", "十次", "一次"]),
    ("士師記 16:17", "大力士參孫告訴大利拉，他的力氣很大是因為從未做過什麼事？", ["剃頭（剃去頭髮）", "喝葡萄酒", "吃牛肉", "穿鎧甲"]),
    ("撒母耳記上 17:49", "大衛只用機弦和一塊光滑的石子，就打死了哪一個非利士巨人？", ["歌利亞", "法老", "尼布甲尼撒", "掃羅"]),
    ("撒母耳記上 16:13", "先知撒母耳用角裡的膏油膏立誰作以色列王，取代掃羅？", ["大衛", "所羅門", "約拿單", "押沙龍"]),
    ("詩篇 23:1", "「耶和華是我的牧者，我必不致缺乏。」出自聖經哪一卷書？", ["詩篇", "箴言", "傳道書", "以賽亞書"]),
    ("列王紀上 3:12", "所羅門王向神求什麼，神就賜給他空前絕後的聰明智慧？", ["智慧（能辨別是非的心）", "長壽", "巨額財富", "滅絕仇敵"]),
    ("列王紀下 2:11", "哪一位先知被火車火馬接去，乘旋風升天了？", ["以利亞", "以賽亞", "耶利米", "撒母耳"]),
    ("但以理書 6:22", "但以理因為堅持向神禱告被丟進獅子坑，神差誰來封住獅子的口？", ["神的使者", "但以理的僕人", "波斯士兵", "烏鴉"]),
    ("約拿書 1:17", "先知約拿在大魚的腹中待了多久？", ["三日三夜", "七日七夜", "四十晝夜", "一日一夜"]),
    ("馬太福音 5:9", "耶穌在登山寶訓中說：「使人和睦的人有福了！因為他們必稱為＿＿。」", ["神的兒子", "天國的王", "世上的鹽", "地上的光"]),
    ("馬太福音 6:9", "耶穌教導門徒禱告（主禱文）的第一句稱呼是什麼？", ["我們在天上的父", "萬軍之耶和華", "以色列的大君王", "創造天地的主"]),
    ("路加福音 10:33", "在耶穌講的比喻中，誰看見被強盜打傷的人就動了慈心、包紮並照顧他？", ["好撒瑪利亞人", "祭司", "利未人", "法利賽人"]),
    ("路加福音 15:20", "在「浪子回頭」的比喻中，小兒子回家時，父親如何迎接他？", ["跑去抱著他的頸項，連連與他親嘴", "責備他不准進門", "要他先做三年苦工", "把門鎖起來"]),
    ("路加福音 19:4", "稅吏撒該因為身量矮小，為了要看耶穌，爬上了什麼樹？", ["桑樹", "橄欖樹", "無花果樹", "松樹"]),
    ("約翰福音 11:43", "耶穌大聲呼叫「拉撒路出來！」，已經死了幾天的拉撒路就從墳墓裡出來了？", ["四天", "一天", "七天", "十天"]),
    ("約翰福音 14:6", "耶穌說：「我就是＿＿、真理、生命；若不藉著我，沒有人能到父那裡去。」", ["道路", "牧者", "活水", "光亮"]),
    ("使徒行傳 2:4", "五旬節那天，門徒被什麼充滿，就按著賜給他們的口才說起別國的話來？", ["聖靈", "智慧", "勇氣", "喜樂"]),
    ("使徒行傳 9:4", "掃羅（後來的保羅）往大馬色去逼迫信徒時，在路上聽見誰對他說話？", ["耶穌", "彼得", "摩西", "巴拿巴"]),
    ("哥林多前書 13:4", "著名的「愛的真諦」中說：「愛是恆久忍耐，又有＿＿。」", ["恩慈", "智慧", "能力", "財富"]),
    ("加拉太書 5:22", "聖靈所結的果子，就是仁愛、喜樂、和平、忍耐、恩慈、良善、信實、溫柔和什麼？", ["節制", "勇敢", "聰明", "謙卑"]),
    ("腓立比書 4:13", "保羅說：「我靠著那加給我力量的，＿＿。」", ["凡事都能做", "必能得勝有餘", "永不感到疲乏", "可移山倒海"]),
    ("啟示錄 22:21", "聖經新約的最後一卷書（也是整本聖經的最後一卷書）是哪一卷？", ["啟示錄", "猶大書", "使徒行傳", "創世記"]),
]

FAMOUS_EASY_BOOKS = {
    "創世記", "出埃及記", "詩篇", "箴言",
    "馬太福音", "馬可福音", "路加福音", "約翰福音", "使徒行傳",
}

EASY_TERMS = {
    "耶穌", "神", "摩西", "大衛", "亞伯拉罕", "亞當", "夏娃", "挪亞", "約瑟",
    "彼得", "保羅", "約翰", "馬利亞", "所羅門", "撒母耳", "但以理", "約拿",
    "以利亞", "信心", "愛心", "盼望", "恩典", "平安", "喜樂", "禱告", "讚美",
    "天國", "永生", "真理", "道路", "生命", "聖靈", "福音", "十字架", "復活",
    "羔羊", "牧者", "嗎哪", "彩虹", "鴿子", "伯利恆", "拿撒勒", "耶路撒冷",
    "埃及", "紅海", "約旦河", "聖殿", "十二", "七日", "三天", "第三日",
}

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

TERM_TO_GROUP = {}
for g_name, terms in SEMANTIC_GROUPS.items():
    for t in terms:
        TERM_TO_GROUP[t] = g_name
SORTED_TERMS = sorted(TERM_TO_GROUP.keys(), key=len, reverse=True)

ALL_ZH_BOOKS = [meta[0] for meta in BOOKS_META.values()]
CATEGORY_TO_BOOKS = defaultdict(list)
for meta in BOOKS_META.values():
    CATEGORY_TO_BOOKS[meta[2]].append(meta[0])

LEVEL_LABELS = {
    "easy": "低級",
    "medium": "中級",
    "hard": "高級",
}


def clean_verse_text(raw: str) -> str:
    text = re.sub(r"\s+", "", raw).strip()
    if text.startswith("「") and "」" not in text:
        text = text[1:]
    if text.endswith("」") and "「" not in text:
        text = text[:-1]
    return text


def strip_notes(text: str) -> str:
    return re.sub(r"（細拉）", "", text).strip()


def has_translator_note(text: str) -> bool:
    return "（" in text or "）" in text or "原文" in text or "或作" in text


def build_fill_question(v_obj, rng: random.Random):
    text = strip_notes(v_obj["text"])
    if len(text) < 12 or len(text) > 75 or has_translator_note(text):
        return None

    candidates = []
    for term in SORTED_TERMS:
        if len(term) < 2:
            continue
        if text.count(term) == 1:
            candidates.append(term)

    if not candidates:
        return None

    rng.shuffle(candidates)
    term = candidates[0]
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

    # Determine difficulty level
    if v_obj["book"] in FAMOUS_EASY_BOOKS and term in EASY_TERMS and len(text) <= 44:
        level = "easy"
    elif len(text) <= 52 and (v_obj["book"] in FAMOUS_EASY_BOOKS or term in EASY_TERMS):
        level = "medium"
    else:
        level = "hard"

    return {
        "type": "fill",
        "typeLabel": "經文填空",
        "level": level,
        "levelLabel": LEVEL_LABELS[level],
        "q": f"請根據和合本聖經選出最適合填入空格的詞語：\n「{masked}」",
        "opts": options,
        "ans": options.index(term),
    }


def build_speaker_question(v_obj, rng: random.Random):
    text = strip_notes(v_obj["text"])
    if len(text) < 14 or len(text) > 80 or has_translator_note(text):
        return None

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
                level = "easy" if (v_obj["book"] in FAMOUS_EASY_BOOKS and target in EASY_TERMS and len(text) <= 45) else "medium"
                return {
                    "type": "speaker",
                    "typeLabel": "人物對話",
                    "level": level,
                    "levelLabel": LEVEL_LABELS[level],
                    "q": f"在以下和合本經文中，{subject}是對誰說話？\n「{subject}對（　　）說：{rest}」",
                    "opts": options,
                    "ans": options.index(target),
                }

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
                level = "easy" if (v_obj["book"] in FAMOUS_EASY_BOOKS and speaker in EASY_TERMS and len(text) <= 45) else "medium"
                return {
                    "type": "speaker",
                    "typeLabel": "人物對話",
                    "level": level,
                    "levelLabel": LEVEL_LABELS[level],
                    "q": f"在以下和合本經文中，說這段話的人是誰？\n「（　　）說：{rest}」",
                    "opts": options,
                    "ans": options.index(speaker),
                }

    return None


def extract_clause_pair(text: str):
    if len(text) < 18 or len(text) > 72 or has_translator_note(text):
        return None
    parts = re.split(r"([，；：])", text, maxsplit=1)
    if len(parts) < 3:
        return None
    prefix = parts[0] + parts[1]
    suffix = parts[2].strip()
    if len(prefix) < 9 or len(prefix) > 36:
        return None
    if len(suffix) < 8 or len(suffix) > 28:
        return None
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
    if v_obj["book"] in FAMOUS_EASY_BOOKS and len(text) <= 36:
        level = "medium"
    elif len(text) <= 48:
        level = "medium"
    else:
        level = "hard"

    return {
        "type": "next",
        "typeLabel": "經文接龍",
        "level": level,
        "levelLabel": LEVEL_LABELS[level],
        "q": f"請接續這段和合本聖經的下一句：\n「{prefix}＿＿＿＿＿＿」",
        "opts": options,
        "ans": options.index(suffix),
    }


def is_distinctive_for_book(text: str) -> bool:
    if len(text) < 20 or len(text) > 65 or has_translator_note(text):
        return False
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
    level = "medium" if v_obj["book"] in FAMOUS_EASY_BOOKS and any(t in text for t in EASY_TERMS) else "hard"
    return {
        "type": "book",
        "typeLabel": "書卷出處",
        "level": level,
        "levelLabel": LEVEL_LABELS[level],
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
        "level": "hard",
        "levelLabel": LEVEL_LABELS["hard"],
        "q": f"下列哪一句和合本經文出自《{book_zh}》？",
        "opts": options,
        "ans": options.index(text),
    }


def main():
    rng = random.Random(SEED)
    with open(CHIUN_PATH, "r", encoding="utf-8") as f:
        raw_data = json.load(f)

    all_verses = []
    ref_lookup = {}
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
                ref = f"{book_zh} {ch_num}:{v_num}"
                v_obj = {
                    "book": book_zh,
                    "testament": testament,
                    "cat": cat,
                    "ch": ch_num,
                    "v": v_num,
                    "ref": ref,
                    "text": cleaned,
                }
                all_verses.append(v_obj)
                ref_lookup[ref] = v_obj
                if is_distinctive_for_book(strip_notes(cleaned)) and len(cleaned) <= 50:
                    verses_by_book[book_zh].append(v_obj)
                pair = extract_clause_pair(strip_notes(cleaned))
                if pair:
                    clause_pool_by_cat[cat].append(pair[1])

    print(f"Loaded {len(all_verses)} verses across {len(raw_data['books'])} books.")

    questions_by_cat = defaultdict(list)
    type_counts = defaultdict(int)
    level_counts = defaultdict(int)
    used_refs = set()
    total_generated = 0

    # 1. Insert curated beginner-friendly Bible questions first (all marked level='easy')
    for ref, q_text, raw_opts in CURATED_EASY:
        v_obj = ref_lookup[ref]
        correct_ans = raw_opts[0]
        opts = list(raw_opts)
        rng.shuffle(opts)
        ans_idx = opts.index(correct_ans)
        assert len(opts) == 4 and len(set(opts)) == 4

        total_generated += 1
        used_refs.add(ref)
        type_counts["basic"] += 1
        level_counts["easy"] += 1

        questions_by_cat[v_obj["cat"]].append({
            "id": total_generated,
            "cat": v_obj["cat"],
            "testament": v_obj["testament"],
            "book": v_obj["book"],
            "ref": ref,
            "verseText": v_obj["text"],
            "type": "basic",
            "typeLabel": "聖經常識",
            "level": "easy",
            "levelLabel": LEVEL_LABELS["easy"],
            "q": q_text,
            "opts": opts,
            "ans": ans_idx,
        })

    # 2. Shuffle verses and prioritize easy/medium/hard balance across the remaining questions
    shuffled = list(all_verses)
    rng.shuffle(shuffled)

    # First pass: prioritize easy fill/speaker questions so 'easy' tier has plenty of questions (~2,000+)
    for v_obj in shuffled:
        if total_generated >= TARGET_TOTAL:
            break
        if v_obj["ref"] in used_refs:
            continue

        q_data = None
        if v_obj["book"] in FAMOUS_EASY_BOOKS:
            q_data = build_speaker_question(v_obj, rng) or build_fill_question(v_obj, rng)

        if q_data is not None and q_data["level"] == "easy":
            opts = q_data["opts"]
            assert len(opts) == 4 and len(set(opts)) == 4
            total_generated += 1
            used_refs.add(v_obj["ref"])
            type_counts[q_data["type"]] += 1
            level_counts[q_data["level"]] += 1
            questions_by_cat[v_obj["cat"]].append({
                "id": total_generated,
                "cat": v_obj["cat"],
                "testament": v_obj["testament"],
                "book": v_obj["book"],
                "ref": v_obj["ref"],
                "verseText": v_obj["text"],
                "type": q_data["type"],
                "typeLabel": q_data["typeLabel"],
                "level": q_data["level"],
                "levelLabel": q_data["levelLabel"],
                "q": q_data["q"],
                "opts": opts,
                "ans": q_data["ans"],
            })

    # Second pass: balanced fill / next / speaker / book / match
    for v_obj in shuffled:
        if total_generated >= TARGET_TOTAL:
            break
        if v_obj["ref"] in used_refs:
            continue

        q_data = None
        if type_counts["speaker"] < 700:
            q_data = build_speaker_question(v_obj, rng)
        if q_data is None and type_counts["fill"] < 4200:
            q_data = build_fill_question(v_obj, rng)
        if q_data is None and type_counts["next"] < 2700:
            q_data = build_next_question(v_obj, clause_pool_by_cat, rng)
        if q_data is None and type_counts["book"] < 1900:
            q_data = build_book_question(v_obj, rng)
        if q_data is None and type_counts["match"] < 1200:
            q_data = build_verse_match_question(v_obj, verses_by_book, rng)

        if q_data is not None:
            opts = q_data["opts"]
            assert len(opts) == 4 and len(set(opts)) == 4
            total_generated += 1
            used_refs.add(v_obj["ref"])
            type_counts[q_data["type"]] += 1
            level_counts[q_data["level"]] += 1
            questions_by_cat[v_obj["cat"]].append({
                "id": total_generated,
                "cat": v_obj["cat"],
                "testament": v_obj["testament"],
                "book": v_obj["book"],
                "ref": v_obj["ref"],
                "verseText": v_obj["text"],
                "type": q_data["type"],
                "typeLabel": q_data["typeLabel"],
                "level": q_data["level"],
                "levelLabel": q_data["levelLabel"],
                "q": q_data["q"],
                "opts": opts,
                "ans": q_data["ans"],
            })

    # Pass 3: fill any remainder to exactly 10,000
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
                level_counts[q_data["level"]] += 1
                questions_by_cat[v_obj["cat"]].append({
                    "id": total_generated,
                    "cat": v_obj["cat"],
                    "testament": v_obj["testament"],
                    "book": v_obj["book"],
                    "ref": v_obj["ref"],
                    "verseText": v_obj["text"],
                    "type": q_data["type"],
                    "typeLabel": q_data["typeLabel"],
                    "level": q_data["level"],
                    "levelLabel": q_data["levelLabel"],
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
        "levelCounts": dict(level_counts),
        "categories": [],
    }

    for cat_id, cat_name, cat_desc in CATEGORIES_INFO:
        cat_qs = questions_by_cat[cat_id]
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
        print(f"  {cat_id:12s} ({cat_name}): {len(cat_qs):5d} questions")

    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f"\nSuccessfully generated {total_generated} verified CUV questions!")
    print("Type distribution:", dict(type_counts))
    print("Level distribution:", dict(level_counts))


if __name__ == "__main__":
    main()
