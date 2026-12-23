-- New kinds of on-chain work for passkey accounts. On their own because Postgres
-- cannot add an enum value and use it in the same transaction.
alter type tx_kind add value if not exists 'create_account';
alter type tx_kind add value if not exists 'add_passkey';
alter type tx_kind add value if not exists 'remove_passkey';
alter type tx_kind add value if not exists 'announce_recovery';
alter type tx_kind add value if not exists 'cancel_recovery';
alter type tx_kind add value if not exists 'finish_recovery';
alter type tx_kind add value if not exists 'move_balance';
