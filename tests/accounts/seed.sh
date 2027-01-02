B=http://localhost:8772; q(){ curl -s -X POST $B/_sql --data-binary "$1"; }
for u in amina:Kenya:Amina_Test brian:Ghana:Brian_Test; do IFS=: read n c f <<<"$u"; curl -s -X POST $B/auth/v1/signup -d "{\"email\":\"$n@example.test\",\"password\":\"Blue-Mango-4821x\",\"data\":{\"full_name\":\"${f/_/ }\",\"country\":\"$c\",\"terms\":\"yes\",\"terms_version\":\"2027-01\"}}" >/dev/null; done
q "update auth.users set email_confirmed_at=now() where email like '%example.test'" >/dev/null; q "select email,email_confirmed_at is not null ok from auth.users"
