#!/bin/sh
# Dedicated application Redis only. Never log or place secrets in process argv.
set -eu
umask 077
read_hex() {
  value=$(cat "/run/secrets/$1")
  case "$value" in *[!0-9a-f]*|'') exit 1 ;; esac
  [ "${#value}" = 64 ] || exit 1
  printf '%s' "$value"
}
runtime=$(read_hex redis_runtime_password)
verifier=$(read_hex redis_verifier_password)
operator=$(read_hex redis_operator_password)
[ "$runtime" != "$verifier" ] && [ "$runtime" != "$operator" ] && [ "$verifier" != "$operator" ]
mkdir -p /tmp/redis
cat > /tmp/redis/redis.conf <<EOF
bind 0.0.0.0
protected-mode yes
port 0
tls-port 6379
tls-cert-file /run/secrets/redis_server_cert
tls-key-file /run/secrets/redis_server_key
tls-ca-cert-file /run/secrets/redis_ca
tls-auth-clients no
tls-protocols "TLSv1.2 TLSv1.3"
dir /data
appendonly yes
appendfsync always
no-appendfsync-on-rewrite no
aof-load-truncated no
aof-use-rdb-preamble yes
maxmemory 128mb
maxmemory-policy noeviction
save ""
stop-writes-on-bgsave-error yes
# Redis 7.2 AOF EXEC replay uses default-user command/key permissions. Keep its
# internal replay authority, but disallow ALL network authentication to it.
user default off resetpass ~* &* +@all
user cc_operator on >${operator} ~* &* +@all
user cc_runtime on >${runtime} ~bull:code-executions:* ~bull:code-submissions:* ~rate-limit:* %R~codecadence:runtime:resource-identity &bull:* +@all -@admin -flushdb -flushall +info +acl|whoami +client|setname +client|id
user cc_verifier on >${verifier} %R~codecadence:runtime:resource-identity +get +ping +info +acl|whoami
EOF
unset runtime verifier operator
# Marker provisioning is an explicit operator step after fresh-target identity
# verification, never an automatic startup replacement after data loss.
exec redis-server /tmp/redis/redis.conf
