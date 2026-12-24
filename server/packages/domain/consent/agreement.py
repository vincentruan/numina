"""The privacy agreement a consent lease is bound to.

The agreement text is user-facing: it states opt-in, periodic execution,
filename+hash-only retention, destroy-after-processing, and revocation.

A lease records the SHA-256 of the exact text the user accepted. When the text
changes, the version and hash change with it, and every older lease stops
passing the gate until the user re-consents.
"""

from __future__ import annotations

import hashlib

from packages.db.models.consent_lease import COST_TAGS

__all__ = [
    "COST_TAGS",
    "CURRENT_AGREEMENT_TEXT",
    "CURRENT_AGREEMENT_VERSION",
    "current_agreement_hash",
]

CURRENT_AGREEMENT_VERSION = "v1"

# The heading must name this exact version: the version check and the text
# hash check in the gate only bind the user's consent to the text if a lease
# cannot carry one version's label with another version's text.
CURRENT_AGREEMENT_TEXT = f"""邮件账单导入隐私协议（{CURRENT_AGREEMENT_VERSION}）

一、功能开启需要你主动同意
邮件账单导入默认关闭。只有你主动同意本协议后，系统才会获得一份可撤销的同意租约，
并据此在租约范围内定期读取你指定的邮箱，提取银行账单附件用于分类统计。

二、我们只保留文件名与哈希
从你邮箱下载的账单文件，系统只记录文件名和该文件的 SHA-256 哈希值，
不保留账单原文、不保留附件正文，也不保留解析中间产物。

三、处理后立即销毁
账单文件在解析与分类完成后立即销毁，系统不会在本机长期保存原始附件。

四、交给模型的数据尽可能精简
用于分类的请求只包含分类所必需的最少字段（哈希值、金额、币种、商户、交易日期、
分类提示），不包含文件名、发件人、邮件头或附件正文。

五、只读访问
系统只读取账单邮件，不会标记邮件为已读，也不会写入或修改你的邮箱。

六、你随时可以撤销，撤销即彻底失效
撤销后，系统删除该同意租约的包裹密钥，已保存的邮箱令牌在密码学意义上不可恢复，
定期导入随之停止。历史记录只包含文件名与哈希，撤销不会删除它们，但此后不再新增。

七、到期需要重新同意
同意租约带有到期时间，到期后功能停止，不会自动续期；继续使用需要你重新同意。
"""


def current_agreement_hash() -> str:
    """SHA-256 (hex) of the exact current agreement text, UTF-8 encoded."""
    return hashlib.sha256(CURRENT_AGREEMENT_TEXT.encode("utf-8")).hexdigest()
