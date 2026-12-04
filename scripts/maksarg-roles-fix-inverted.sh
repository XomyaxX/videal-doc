#!/usr/bin/env bash
# Данные: назначения плана по ролям с концом раньше начала (PipeRoleAssign.endsOn < startsOn), напр. «Аним» 2027-01-01 — 2026-12-01.
# Такие строки — несостоявшиеся назначения. По умолчанию DRY-RUN: только список, БД не меняется.
#   DB=/path/videal.db bash scripts/maksarg-roles-fix-inverted.sh                 # dry-run
#   DB=… BACKUP_DIR=/srv/backups/… I_HAVE_OWNER_YES=да RELEASE_BACKUP_OK=да bash scripts/maksarg-roles-fix-inverted.sh --apply
#   DB=… I_HAVE_OWNER_YES=да bash scripts/maksarg-roles-fix-inverted.sh --rollback /srv/backups/…/inverted-assigns-rollback-….sql
# --apply: ОДНОЙ транзакцией удаляет только строки без факта (PipeRoleFact) — связи PipeRoleLink на них уходят каскадом, поэтому
# до удаления они сохраняются в rollback-SQL (INSERT OR IGNORE, значения как есть — createdAt тем же типом, что в БД).
# Проверки (решение SEO 03.12 14:20):
#   * до удаления: число INSERT в rollback-файле = числу удаляемых назначений и уходящих каскадом связей, иначе STOP (rc=3), БД не тронута;
#   * в транзакции, до DELETE: к удалению ровно N назначений без факта и M связей (CHECK), иначе STOP (rc=3) без записи;
#   * --rollback: до чтения — отпечаток файла (число и sha256 INSERT) против заголовка, иначе STOP (rc=3) без изменений;
#     после — SELECT по id из заголовка, строки побайтно (.mode insert) сверяются с файлом; расхождение → rc=4 и честные числа.
# Повторный запуск: перевёрнутых строк нет → «нечего чинить», БД не меняется (идемпотентно).
# sqlite3 — только SQL аргументами (и .read внутри аргумента). Форма `sqlite3 "$DB" "<cmd>" < file` запрещена: stdin молча игнорируется.
set -euo pipefail
set +x
DB=${DB:?укажите DB=/путь/videal.db}
MODE=${1:-dry-run}
[[ -f $DB ]] || { echo "STOP: нет файла БД $DB"; exit 1; }
q() { sqlite3 -bail -cmd ".timeout 10000" "$DB" "$@"; }
sha() { sha256sum | cut -d' ' -f1; }
ID_RE='^[A-Za-z0-9_-]+$'
# id через запятую → 'a','b' (id проверены регуляркой, кавычки внутри невозможны)
sqlin() { local out="" x; IFS=, read -ra _ids <<<"$1"; for x in "${_ids[@]}"; do [[ $x =~ $ID_RE ]] || { echo "STOP: недопустимый id «$x»" >&2; exit 3; }; out+="${out:+,}'$x'"; done; printf '%s' "$out"; }
# строки отката для таблицы по списку id (порядок по id) — тот же генератор при apply и при сверке после rollback
dump_rows() { local t=$1 ids=$2; [[ -z $ids ]] && return 0; q ".mode insert $t" "SELECT * FROM $t WHERE id IN ($(sqlin "$ids")) ORDER BY id;" | sed 's/^INSERT INTO/INSERT OR IGNORE INTO/'; }
ins_lines() { grep -E "^INSERT OR IGNORE INTO \"?$2\"? " "$1" || true; }
cnt() { if [[ -z $1 ]]; then echo 0; else printf '%s\n' "$1" | wc -l | tr -d ' '; fi; }
hdr() { sed -n "s/^-- $2: //p" "$1" | head -1; }

have=$(q "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='PipeRoleAssign';")
[[ $have == 1 ]] || { echo "В БД нет таблицы PipeRoleAssign (v7 ещё не выкачен) — нечего чинить."; exit 0; }
WHERE="endsOn IS NOT NULL AND endsOn < startsOn"
if [[ $MODE != --rollback ]]; then
total=$(q "SELECT count(*) FROM PipeRoleAssign WHERE $WHERE;")
echo "Перевёрнутых назначений (endsOn < startsOn): $total"
if [[ $total -gt 0 ]]; then
  echo "id|dept|role|userId|stubKey|startsOn|endsOn|фактов|связей|действие"
  q ".separator |" "SELECT a.id,a.dept,a.role,coalesce(a.userId,''),a.stubKey,a.startsOn,a.endsOn,
      (SELECT count(*) FROM PipeRoleFact f WHERE f.assignId=a.id),
      (SELECT count(*) FROM PipeRoleLink l WHERE l.directorAssignId=a.id OR l.promptAssignId=a.id),
      CASE WHEN (SELECT count(*) FROM PipeRoleFact f WHERE f.assignId=a.id)=0 THEN 'аннулировать (удалить)' ELSE 'НЕ ТРОГАТЬ: есть факт' END
    FROM PipeRoleAssign a WHERE $WHERE ORDER BY a.dept,a.role,a.startsOn;"
fi
fi
case $MODE in
  dry-run|--dry-run) echo "DRY-RUN: ничего не изменено. Для применения: --apply с I_HAVE_OWNER_YES=да RELEASE_BACKUP_OK=да BACKUP_DIR=…"; exit 0;;
  --apply)
    [[ ${I_HAVE_OWNER_YES:-} == да ]] || { echo "STOP: нужен I_HAVE_OWNER_YES=да"; exit 2; }
    [[ ${RELEASE_BACKUP_OK:-} == да ]] || { echo "STOP: нужен RELEASE_BACKUP_OK=да"; exit 2; }
    [[ -n ${BACKUP_DIR:-} && -d $BACKUP_DIR ]] || { echo "STOP: BACKUP_DIR должен быть существующим каталогом бэкапа"; exit 2; }
    [[ $total -gt 0 ]] || { echo "Нечего чинить — БД не менялась."; exit 0; }
    # список фиксируется один раз: дальше удаляются ровно эти id, а не повторный подзапрос
    A_IDS=$(q "SELECT group_concat(id, ',') FROM (SELECT a.id FROM PipeRoleAssign a WHERE $WHERE AND NOT EXISTS (SELECT 1 FROM PipeRoleFact f WHERE f.assignId=a.id) ORDER BY a.id);")
    [[ -n $A_IDS ]] || { echo "Все перевёрнутые строки с фактом — не трогаю."; exit 0; }
    AIN=$(sqlin "$A_IDS")
    L_IDS=$(q "SELECT coalesce(group_concat(id, ','),'') FROM (SELECT id FROM PipeRoleLink WHERE directorAssignId IN ($AIN) OR promptAssignId IN ($AIN) ORDER BY id);")
    IFS=, read -ra _a <<<"$A_IDS"; N_A=${#_a[@]}
    if [[ -n $L_IDS ]]; then IFS=, read -ra _l <<<"$L_IDS"; N_L=${#_l[@]}; else N_L=0; fi
    TS=$(date +%Y%m%d-%H%M%S)
    RB="$BACKUP_DIR/inverted-assigns-rollback-$TS.sql"
    [[ ! -e $RB ]] || { echo "STOP: $RB уже существует"; exit 3; }
    A_SQL=$(dump_rows PipeRoleAssign "$A_IDS")
    L_SQL=$(dump_rows PipeRoleLink "$L_IDS")
    BODY=$(printf '%s\n' "$A_SQL"; [[ -n $L_SQL ]] && printf '%s\n' "$L_SQL"; true)
    {
      echo "-- откат fix-inverted: вернуть аннулированные назначения и их связи. $(date '+%F %T %Z')"
      echo "-- assign-ids: $A_IDS"
      echo "-- link-ids: $L_IDS"
      echo "-- expect: assign=$N_A link=$N_L"
      echo "-- insert-sha256: $(printf '%s\n' "$BODY" | sha)"
      echo "BEGIN IMMEDIATE;"
      printf '%s\n' "$BODY"
      echo "COMMIT;"
    } > "$RB"
    chmod 600 "$RB"
    # проверка 1 (до любых изменений): число INSERT в файле = числу удаляемых строк
    fa=$(cnt "$(ins_lines "$RB" PipeRoleAssign)"); fl=$(cnt "$(ins_lines "$RB" PipeRoleLink)"); fall=$(grep -c '^INSERT' "$RB" || true)
    echo "rollback-SQL: $RB (INSERT: назначений $fa из $N_A, связей $fl из $N_L, всего $fall)"
    if [[ $fa != "$N_A" || $fl != "$N_L" || $fall != $((N_A + N_L)) ]]; then
      echo "STOP: число INSERT в откате не совпадает с удаляемыми строками (назначений $fa≠$N_A или связей $fl≠$N_L, всего $fall) — БД НЕ менялась"
      exit 3
    fi
    # PRAGMA foreign_keys=ON: каскад на PipeRoleLink (фактов у этих строк нет). Сверка внутри BEGIN IMMEDIATE ДО DELETE
    # (CHECK в TEMP-таблице, запись уже заблокирована — между сверкой и удалением строки не изменятся): при расхождении
    # -bail обрывает выполнение до первой записи в БД.
    if ! q "PRAGMA foreign_keys=ON;" "BEGIN IMMEDIATE;" \
      "CREATE TEMP TABLE _fixinv_chk(what TEXT, got INT, want INT, CHECK(got=want));" \
      "INSERT INTO _fixinv_chk SELECT 'assign', count(*), $N_A FROM PipeRoleAssign a WHERE a.id IN ($AIN) AND $WHERE AND NOT EXISTS (SELECT 1 FROM PipeRoleFact f WHERE f.assignId=a.id);" \
      "INSERT INTO _fixinv_chk SELECT 'link', count(*), $N_L FROM PipeRoleLink WHERE directorAssignId IN ($AIN) OR promptAssignId IN ($AIN);" \
      "DELETE FROM PipeRoleAssign WHERE id IN ($AIN);" \
      "COMMIT;"; then
      echo "STOP: в транзакции строк к удалению не столько, сколько в откате — удаление не выполнено, БД не менялась"
      exit 3
    fi
    left=$(q "SELECT count(*) FROM PipeRoleAssign WHERE $WHERE AND NOT EXISTS (SELECT 1 FROM PipeRoleFact f WHERE f.assignId=PipeRoleAssign.id);")
    echo "APPLY: аннулировано $N_A (связей каскадом $N_L), осталось без факта: $left"
    [[ $left == 0 ]];;
  --rollback)
    RB=${2:?укажите файл rollback-SQL}
    [[ ${I_HAVE_OWNER_YES:-} == да ]] || { echo "STOP: нужен I_HAVE_OWNER_YES=да"; exit 2; }
    [[ -f $RB ]] || { echo "STOP: нет $RB"; exit 1; }
    [[ $RB != *"'"* ]] || { echo "STOP: апостроф в пути отката"; exit 1; }
    A_IDS=$(hdr "$RB" assign-ids); L_IDS=$(hdr "$RB" link-ids); EXP=$(hdr "$RB" expect); WANT_SHA=$(hdr "$RB" insert-sha256)
    [[ -n $A_IDS && -n $EXP && -n $WANT_SHA ]] || { echo "STOP: в откате нет отпечатка (assign-ids/expect/insert-sha256) — файл старого формата или испорчен, БД не менялась"; exit 3; }
    [[ $EXP =~ ^assign=([0-9]+)\ link=([0-9]+)$ ]] || { echo "STOP: испорчена строка expect: «$EXP»"; exit 3; }
    N_A=${BASH_REMATCH[1]}; N_L=${BASH_REMATCH[2]}
    sqlin "$A_IDS" >/dev/null; [[ -z $L_IDS ]] || sqlin "$L_IDS" >/dev/null
    FA=$(ins_lines "$RB" PipeRoleAssign); FL=$(ins_lines "$RB" PipeRoleLink)
    fa=$(cnt "$FA"); fl=$(cnt "$FL"); fall=$(grep -c '^INSERT' "$RB" || true)
    GOT_SHA=$(printf '%s\n' "$(printf '%s\n' "$FA"; [[ -n $FL ]] && printf '%s\n' "$FL"; true)" | sha)
    if [[ $fa != "$N_A" || $fl != "$N_L" || $fall != $((N_A + N_L)) || $GOT_SHA != "$WANT_SHA" ]]; then
      echo "STOP: откат не совпадает с отпечатком (INSERT назначений $fa/$N_A, связей $fl/$N_L, всего $fall; sha256 ${GOT_SHA:0:12}≠${WANT_SHA:0:12}?) — БД НЕ менялась"
      exit 3
    fi
    q "PRAGMA foreign_keys=ON;" ".read '$RB'"
    # сверка после: строки по id из заголовка, побайтно в том же формате .mode insert
    DA=$(dump_rows PipeRoleAssign "$A_IDS"); DL=$(dump_rows PipeRoleLink "$L_IDS")
    ga=$(cnt "$DA"); gl=$(cnt "$DL")
    sa=$([[ $DA == "$FA" ]] && echo совпадают || echo РАСХОДЯТСЯ); sl=$([[ $DL == "$FL" ]] && echo совпадают || echo РАСХОДЯТСЯ)
    inv=$(q "SELECT count(*) FROM PipeRoleAssign WHERE $WHERE;")
    echo "ROLLBACK: в БД назначений $ga из $N_A ($sa с откатом), связей $gl из $N_L ($sl). Перевёрнутых теперь: $inv"
    if [[ $ga != "$N_A" || $gl != "$N_L" || $DA != "$FA" || $DL != "$FL" ]]; then
      echo "ОШИБКА: после отката БД не совпадает с файлом отката (INSERT OR IGNORE мог пропустить конфликтующие строки) — разберите вручную"
      exit 4
    fi
    echo "ROLLBACK: строки возвращены и сверены (повтор безопасен).";;
  *) echo "режим: (по умолчанию dry-run) | --apply | --rollback FILE"; exit 1;;
esac
