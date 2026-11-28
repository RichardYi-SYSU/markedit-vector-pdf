## Part 0 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 1 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 2 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 3 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 4 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 5 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 6 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 7 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 8 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 9 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 10 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 11 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 12 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 13 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。


## Part 14 MarkEdit PDF 导出测试文档

这是一段**中文正文**，包含 *斜体*、~~删除线~~、`inline code` 以及 [链接](https://github.com/MarkEdit-app/MarkEdit)。English text mixed with 中文，标点符号：，。！？“引号”《书名号》。Emoji 😀🚀👍🏽。

## 1. 数学公式

行内公式 $E = mc^2$，以及 $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ 和 $\sqrt{x^2 + y^2}$。

块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

$$
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{pmatrix}, \quad
f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}
$$

## 2. Mermaid 流程图

```mermaid
flowchart LR
    A[开始] --> B{是否通过?}
    B -- 是 --> C[导出 PDF]
    B -- 否 --> D[修改文档]
    D --> B
    C --> E((结束))
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as MarkEdit
    U->>M: 点击导出
    M-->>U: 保存 PDF
```

## 3. 代码块

```python
def fib(n: int) -> int:
    """计算斐波那契数列（中文注释）"""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

print(fib(10))  # 输出 55
```

```typescript
const message: string = "Hello, 世界! This is a very long line of code that should wrap nicely inside the PDF page instead of being clipped off at the right edge";
export function greet(name: string) { return `Hi ${name}`; }
```

## 4. 表格

| 名称 | 类型 | 说明 |
| :--- | :---: | ---: |
| KaTeX | 数学 | 公式渲染 |
| Mermaid | 图表 | 流程图、时序图 |
| highlight.js | 代码 | 语法高亮 |

## 5. 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项 A
  - 嵌套项 B
    - 更深一层
1. 有序列表
2. 第二项
3. 第三项

- [x] 已完成任务
- [ ] 未完成任务

> 这是一段引用文字。
> 第二行引用。

> [!NOTE]
> GitHub 风格提示框，支持 **加粗**。

> [!WARNING]
> 警告提示框。

## 6. 图片

![渐变图片](assets/gradient.png)

![JPEG 图片](assets/photo.jpg)

---

脚注示例[^1]。

[^1]: 这是脚注内容。
