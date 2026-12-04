# AI 能力歧義澄清流程 — Alpha

> 狀態：Canonical Alpha 規則
> 目的：當玩家只輸入能力名稱與作用範圍，而名稱存在多種合理機械解讀時，AI 不應直接武斷採用其中一種，而應先提供少量候選方向讓玩家選擇。

---

## 1. 核心原則

玩家建立自創能力時仍維持最小輸入：

```text
能力名稱
作用範圍／目標模式
```

不新增強制描述欄位。

AI 先判斷該名稱是否具有足夠明確的語意。

若只有一個明顯合理方向，直接生成完整能力提案。

若存在兩種或以上彼此機制差異很大的合理解讀，先進入「歧義澄清模式」。

---

## 2. 歧義澄清模式

流程：

```text
玩家輸入名稱 + 作用範圍
↓
AI 分析語意
↓
是否存在多個合理機械方向？
├─ 否 → 直接生成完整能力提案
└─ 是 → 顯示 2 個主要解讀方向
          ↓
       玩家選擇較接近的方向
          ↓
       AI 再生成完整數值提案
```

Alpha 預設提供 **2 個選項**。

只有在兩個選項仍不足以涵蓋主要合理解讀時，才可提供第 3 個選項。

避免一次顯示大量選項，否則會將創作流程變成問卷。

---

## 3. 萬華鏡範例

玩家輸入：

```text
名稱：萬華鏡
作用範圍：範圍
```

AI 判斷名稱可能有多種合理含義，因此不應直接替玩家決定。

介面可顯示：

```text
「萬華鏡」可以有不同的能力方向。
哪一種比較接近你的想法？

A. 幻象迷宮
在範圍內製造大量重疊假影，使敵人難以分辨真實位置。
偏向：幻覺／感知干擾／降低命中

B. 光學折射
扭曲範圍內的光線，使攻擊方向、距離與位置產生錯覺。
偏向：致盲／位移誤判／防禦型控制
```

玩家選擇其中一項後，AI 才根據：

```text
屬性
真正能力階級
參考尺度
作用範圍
效果類別
作用層面
總威力預算
```

生成完整數值提案。

---

## 4. 玩家選項不是完整技能

歧義澄清階段只應描述「方向」，不應立即顯示完整傷害、魔力、回合數、機率等權威數值。

例如可以顯示：

```text
偏向：幻覺／感知干擾
```

但不應在此階段先定：

```text
持續 4 回合
命中 -20
魔力 12
```

正式數值在玩家選定方向後，由 AI 依照正式 Reference / Scale Table 計算。

---

## 5. 不可受角色目前學習能力限制

能力概念澄清與能力建立，仍然和角色目前能否學習該能力完全分離。

例如一個只有一階火元素能力的角色，也可以建立名稱非常高階的能力。

AI 應判斷該能力本身真正合理的階級，而不是將其降階迎合創作者目前能力。

玩家選擇的歧義方向只是在確認「你想創造的是哪一種東西」，不是在選擇角色現在能學的版本。

---

## 6. 屬性與效果分類保持分離

AI 在澄清時可利用：

```text
屬性：物理／光／暗／火／水／風／土／雷／木／無屬性

效果類別：
傷害
治療
增益
減益
控制
位移
召喚
特殊

作用層面：
身體
精神
感知
環境
```

因此「幻覺」不需要變成新的元素。

同一個幻覺概念可以根據能力語意成為：

```text
光元素 + 感知干擾
暗元素 + 精神控制
水元素 + 感知錯亂
無屬性 + 幻覺
```

AI 應用 Reference 與語意判斷最合理的組合。

---

## 7. 何時不要問玩家

以下情況不應啟動歧義澄清：

1. 名稱與作用方式已非常清楚。
2. 不同解讀只會造成細小數值差異，而不是機械方向差異。
3. AI 可以依現有 Campaign Reference 高信心找到唯一主要解讀。
4. 玩家選擇的技能樹／系別上下文已足以消除歧義。

例如：

```text
火球術 + 單體
```

一般不需要再問「你想要爆炸型還是燃燒型？」；AI 可直接按現有火球 Reference 生成。

---

## 8. 何時應該問玩家

適合啟動澄清的情況包括：

- 名稱抽象，例如「萬華鏡」、「終焉」、「王座」、「空白」；
- 同一名稱可以合理對應完全不同的作用層面；
- 名稱可能是攻擊、控制、增益或召喚等不同類型；
- AI 對主要解讀沒有足夠高信心；
- 選錯方向會令玩家之後收到完全不同的能力。

---

## 9. 玩家仍然保留最終確認

即使玩家已選擇歧義方向，AI 完成正式能力提案後仍需經過原有流程：

```text
AI 完整提案
↓
玩家確認
↓
提交 GM
↓
GM 批准／修改後批准／拒絕
↓
批准後才成為正式能力資料
```

選擇歧義方向不等於批准技能，也不等於角色已學習技能。

---

## 10. Alpha 鎖定方向

1. 玩家建立能力仍只需要輸入名稱與作用範圍／目標模式。
2. AI 對明確名稱直接生成能力，不增加多餘問題。
3. 當名稱存在多個機械上差異明顯的合理解讀時，先啟動歧義澄清。
4. Alpha 預設提供 2 個主要方向，必要時最多 3 個。
5. 澄清選項描述概念方向，不提前鎖定正式數值。
6. 玩家選擇方向後，AI 再以 Reference / Scale Table 產生完整繁體中文能力提案。
7. 能力建立與角色能否學習該能力仍然完全分離。
8. AI 不得因創作者目前階級不足而降低新能力本身的合理階級。
9. 完整 AI 提案仍需玩家確認後才送 GM。
10. GM 仍為 Alpha 最終批准權限。

## Implementation slice — concept-only review

Player Abilities tab now accepts name + target mode, previews one clear direction or two/three ambiguous directions, and submits the confirmed concept to GM Dashboard. D1 records idempotent user-owned concepts and terminal review/cancellation. REVIEWED means concept review only, not formal approval, grant or learning. The manual fallback uses documented 萬華鏡 and 火球術 examples; unknown names retain their concept for GM clarification, rather than pretending to interpret them. Creation remains independent of character qualification.

Optional provider uses the configured GM AI binding and requires additional explicit deployment setting DND_PLAYER_AI_ENABLED=true. It is not enabled in production; per-account UTC daily AI previews are capped at five, and each invocation requires player opt-in. Only name/target mode go to the model, and output is limited to qualitative concepts. No formal values or state mutations are generated. Full numerical proposal remains pending the canonical output/effect scales and GM approval path, not marked complete.


## Manual GM formal definition linkage

After the concept is REVIEWED, GM can explicitly link an existing manually authored active, CLASSIFIED, CAMPAIGN-visible Ability Definition with the same target pattern and an approved resource profile. The GM uses the existing Definition authority to author rules, not a new AI numerical generator. The D1 link retains the reviewing actor/time, allows exact retries and rejects replacement. The player's own concept shows only the linked public name and rank, with no private profile or currently hidden definition details. No acquisition, grant, learning, action or MP effect occurs. The full AI proposal and confirmation workflow remains pending canonical numerical scales.
