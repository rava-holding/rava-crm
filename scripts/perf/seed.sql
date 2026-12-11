-- Synthetic, realistic-volume dataset for performance benchmarking (NEVER run against production).
-- Usage: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/perf/seed.sql
-- Volumes: 150 companies, 500 projects, 1.2k contacts, 40k activities, 12k followups (~25 recurring),
-- 20k followup comments, 60k time entries, 1.5k invoices (+lines), 3k payments, 400 files (small data URLs).
begin;
truncate audit_log, mcp_confirm_used, report_comments, report_approvals, report_emails, payments, invoice_lines, invoice_deductions, invoices,
  time_entries, followup_comments, followup_recurrence, followups, workspace_notes, activities, contacts, files, received_items,
  payment_milestones, projects, client_users, companies restart identity cascade;

insert into companies (name, industry, phone, email, monthly_cap_hours, invoice_prefix)
select 'شرکت ' || g, 'صنعت ' || (g % 12), '021' || (10000000 + g), 'info' || g || '@example.com', case when g % 3 = 0 then 80 else null end, 'C' || (g % 100)
from generate_series(1, 150) g;

insert into projects (company_id, name, client, description, status, progress, due_date, contract_amount)
select 1 + (g % 150), 'پروژه ' || g, 'شرکت ' || (1 + (g % 150)), repeat('توضیح پروژه ', 20),
  (array['در حال انجام','تکمیل‌شده','متوقف'])[1 + g % 3], g % 100, to_char(current_date + (g % 90), 'YYYY-MM-DD'), 1000000000 + g * 1000
from generate_series(1, 500) g;

insert into contacts (project_id, company_id, name, role, company, phone, email)
select 1 + (g % 500), 1 + (g % 150), 'مخاطب ' || g, 'مدیر', 'شرکت ' || (1 + (g % 150)), '0912' || (1000000 + g), 'c' || g || '@example.com'
from generate_series(1, 1200) g;

insert into activities (project_id, kind, title, content, created_at)
select 1 + (g % 500), (array['یادداشت','جلسه','تماس'])[1 + g % 3], 'فعالیت ' || g, repeat('متن فعالیت و جزئیات جلسه ', 6), now() - (g || ' minutes')::interval * 15
from generate_series(1, 40000) g;

-- 12k followups: ~8% personal (no project/company), ~35% done, a few with sub-task parents.
insert into followups (project_id, company_id, title, due_date, status, is_done, priority, owner_side, workspace_type, created_at)
select case when g % 12 = 0 then null else 1 + (g % 500) end,
  null,
  'پیگیری ' || g, to_char(current_date + ((g % 60) - 30), 'YYYY-MM-DD'),
  case when g % 3 = 0 then 'انجام‌شده' else 'باز' end, g % 3 = 0,
  (array['معمولی','بالا','پایین'])[1 + g % 3], case when g % 5 = 0 then 'client' else 'team' end,
  case when g % 12 = 0 then 'PERSONAL' else 'BUSINESS' end, now() - (g || ' minutes')::interval * 40
from generate_series(1, 12000) g;
update followups set personal_category = 'خانه' where workspace_type = 'PERSONAL';
update followups set owner_side = 'team', shared_with_client = false where workspace_type = 'PERSONAL';
update followups set parent_id = id - 1 where id % 7 = 0 and id > 1 and workspace_type = (select f2.workspace_type from followups f2 where f2.id = followups.id - 1);

insert into followup_comments (followup_id, body, created_at)
select 1 + (g % 12000), 'یادداشت داخلی شماره ' || g || ' ' || repeat('متن ', 15), now() - (g || ' minutes')::interval * 7
from generate_series(1, 20000) g;

-- recurring templates (25 personal daily/weekly/monthly rules, already expanded up to today)
insert into followup_recurrence (template_followup_id, freq, interval, until, last_expanded_on)
select id, (array['daily','weekly','monthly'])[1 + id % 3], 1, '', to_char(current_date, 'YYYY-MM-DD')
from followups where workspace_type = 'PERSONAL' and parent_id is null order by id limit 25;

insert into time_entries (project_id, person, work_date, minutes, description, tags, created_at)
select 1 + (g % 500), (array['علی','سارا','رضا','مینا'])[1 + g % 4], to_char(current_date - (g % 700), 'YYYY-MM-DD'), 30 * (1 + g % 8),
  'شرح کار ' || g, case when g % 4 = 0 then array['جلسه','نوع: توسعه'] else '{}'::text[] end, now() - (g || ' minutes')::interval * 9
from generate_series(1, 60000) g;

insert into invoices (number, kind, status, company_id, project_id, issue_date, title)
select 'INV-' || g, 'فاکتور', (array['پیش‌نویس','صادرشده','پرداخت‌شده','باطل'])[1 + g % 4], 1 + (g % 150), 1 + (g % 500), to_char(current_date - (g % 400), 'YYYY-MM-DD'), 'فاکتور ' || g
from generate_series(1, 1500) g;
insert into invoice_lines (invoice_id, description, quantity, unit_price, discount, vat, sort)
select 1 + (g % 1500), 'ردیف ' || g, 1 + g % 3, 5000000 + g, 0, 450000, g % 5 from generate_series(1, 6000) g;
insert into invoice_deductions (invoice_id, title, amount, refundable, sort)
select 1 + (g % 1500), 'بیمه', 250000, true, 0 from generate_series(1, 1500) g;
insert into payments (company_id, project_id, invoice_id, paid_on, amount)
select 1 + (g % 150), 1 + (g % 500), 1 + (g % 1500), to_char(current_date - (g % 400), 'YYYY-MM-DD'), 1000000 + g from generate_series(1, 3000) g;
insert into payment_milestones (project_id, title, percent, amount, sort)
select 1 + (g % 500), 'قسط ' || g, 20, 100000000, g % 4 from generate_series(1, 1500) g;

insert into files (project_id, name, mime, data_url, category)
select 1 + (g % 500), 'file' || g || '.txt', 'text/plain', 'data:text/plain;base64,' || repeat('QUJDREVGR0g=', 20000), 'فایل' from generate_series(1, 400) g;

insert into client_users (company_id, email, name, is_primary)
select g, 'client' || g || '@example.com', 'کاربر ' || g, true from generate_series(1, 150) g;
insert into report_comments (company_id, month, author_kind, author_name, body)
select 1 + (g % 150), '1405-01', 'client', 'x', 'نظر ' || g from generate_series(1, 3000) g;
insert into report_emails (company_id, week_start, week_end, recipients, total_minutes)
select 1 + (g % 150), '2026-01-01', '2026-01-07', 'a@b.c', 100 from generate_series(1, 1500) g;
insert into report_approvals (company_id, month, approved_minutes) select 1 + (g % 150), '1405-0' || (1 + g % 9), 600 from generate_series(1, 900) g;
commit;
analyze;
