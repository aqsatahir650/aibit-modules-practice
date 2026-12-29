from pathlib import Path
import re

p = Path(r"h:\AibitSoft\saloon\V3\backend\src\modules\auth\auth.service.ts")
text = p.read_text(encoding="utf-8")
norm = text.replace("\r\n", "\n")

pattern = (
    r'const user = await this\.db\("users"\)\.where\(\{ email: normalized \}\)\.first\(\);\s*'
    r'// Always same shape to avoid email enumeration\s*'
    r'if \(!user\) return \{ sent: true \};'
)
replacement = (
    'const user = await this.db("users").where({ email: normalized }).first();\n'
    '    if (!user) {\n'
    '      throw errors.notFound("This email is not registered. Please enter a valid email.");\n'
    '    }'
)
out, n = re.subn(pattern, replacement, norm, count=1)
print("replacements", n)
if n != 1:
    i = norm.find("async forgotPassword")
    print(repr(norm[i : i + 600]))
    raise SystemExit(1)
p.write_text(out.replace("\n", "\r\n"), encoding="utf-8")
print("ok")
