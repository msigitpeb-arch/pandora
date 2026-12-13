@echo off
rem Commit for agy: the message is read from .agy-commit-msg because agy allow rules match exact commands only.
if not exist .agy-commit-msg (echo commit: tulis pesan ke .agy-commit-msg dulu & exit /b 1)
git add -A || exit /b 1
git commit -q -F .agy-commit-msg || exit /b 1
del .agy-commit-msg
git log --oneline -1
