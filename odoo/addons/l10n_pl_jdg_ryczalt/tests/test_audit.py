"""Regresje z audytu 2026-12-28. SZACUNEK, NIE PORADA PODATKOWA."""

import datetime as dt

from odoo.exceptions import UserError
from odoo.tests import tagged
from odoo.tests.common import freeze_time
from odoo.tools import mute_logger

from odoo.addons.l10n_pl_jdg_ryczalt.models.calc import CalcContext

from .test_iter4 import DAY, TODAY, InvoiceCase


@tagged("post_install", "-at_install", "jdg_audit")
class TestAudit(InvoiceCase):
    def setUp(self):
        super().setUp()
        self.profile.write({"start_date": dt.date(2027, 1, 1), "advance_rhythm": "quarterly"})

    @freeze_time(TODAY)
    def test_second_correction_blocked_while_draft_exists(self):
        self._fill_seller()
        inv = self._issue(self._entry(49))
        wizard = self.env["jdg.invoice.correction.wizard"]
        wizard.create({"invoice_id": inv.id, "reason": "zwrot", "amount": 49.0}).action_confirm()
        before = self.Entry.search_count([])
        with self.assertRaises(UserError):
            wizard.create({"invoice_id": inv.id, "reason": "zwrot", "amount": 49.0}).action_confirm()
        self.assertEqual(self.Entry.search_count([]), before)

    def test_manual_rate_survives_draft_edit(self):
        entry = self._entry(10, post=False, currency_id=self.eur.id, fx_rate=4.5)
        entry.write({"amount": 20})
        self.assertEqual((entry.fx_source, entry.fx_rate, entry.pln_amount), ("manual", 4.5, 90.0))
        entry.write({"income_date": DAY + dt.timedelta(days=1), "fx_rate": 4.6})
        self.assertEqual((entry.fx_source, entry.pln_amount), ("manual", 92.0))

    def test_refund_uses_vat_of_original_entry(self):
        sale = self._entry(123)
        self.profile.vat_status = "active"
        refund = self._entry(-123, kind="refund", reverses_id=sale.id)
        self.assertEqual((refund.vat_due, refund.tax_base_pln), (False, -123.0))

    def test_system_fields_rejected_in_write(self):
        entry = self._entry(10, post=False)
        for vals in ({"state": "posted"}, {"tax_base_pln": 0.0}, {"seq_no": 99}):
            with self.assertRaises(UserError):
                entry.write(vals)
        entry.action_post()
        with self.assertRaises(UserError):
            entry.with_context(jdg_posting=True).write({"vat_shadow": 0.0})
        draft = self._draft(self._entry(20))
        for vals in ({"state": "issued"}, {"number": "FV/2027/0099"}, {"amount_gross": 1.0}):
            with self.assertRaises(UserError):
                draft.write(vals)

    @freeze_time(TODAY)
    def test_no_new_line_on_issued_invoice(self):
        self._fill_seller()
        inv = self._issue(self._entry(49))
        with self.assertRaises(UserError):
            self.env["jdg.invoice.line"].create({"invoice_id": inv.id, "name": "x", "amount_gross": 1000})
        with mute_logger("odoo.sql_db"), self.assertRaises(Exception), self.env.cr.savepoint():
            self.env.cr.execute("INSERT INTO jdg_invoice_line (invoice_id, name) VALUES (%s, 'x')", (inv.id,))

    @freeze_time("2027-04-25 12:00:00")
    def test_partial_advance_keeps_deadline_and_is_not_carried_over(self):
        self._entry(30000, day=dt.date(2027, 2, 1))
        company = self.env.company
        ctx = CalcContext(self.env, self.profile, dt.date(2027, 6, 30))
        due = float(ctx.period_advance(dt.date(2027, 1, 1), dt.date(2027, 3, 31))["advance"])
        self.env["jdg.deadline"]._generate(company, dt.date(2027, 4, 1))
        deadline = self.env["jdg.deadline"].search([("company_id", "=", company.id), ("key", "=", "advance:2027-01")])
        pay = {"kind": "income_tax_advance", "for_month": dt.date(2027, 1, 1), "paid_on": dt.date(2027, 4, 20)}
        payment = self.env["jdg.contribution.payment"]
        payment.create(dict(pay, amount=100.0))
        self.assertEqual(deadline.state, "todo")
        later = CalcContext(self.env, self.profile, dt.date(2027, 6, 30))
        self.assertEqual(float(later.period_advance(dt.date(2027, 4, 1), dt.date(2027, 6, 30))["previous"]), due)
        payment.create(dict(pay, amount=due - 100.0))
        self.assertEqual(deadline.state, "done")

    def test_donation_window_covers_five_full_years_back(self):
        self.profile.start_date = dt.date(2026, 1, 1)
        self._entry(100, day=dt.date(2026, 1, 2), kind="donation", donor_key="a")
        ctx = CalcContext(self.env, self.profile, dt.date(2031, 12, 31))
        self.assertEqual(ctx.donations(dt.date(2031, 12, 31))["top_total"], 100.0)

    def test_health_annual_extra_after_crossing_threshold(self):
        self._entry(1000, day=dt.date(2027, 1, 5))
        self._entry(70000, day=dt.date(2027, 3, 5))
        ctx = CalcContext(self.env, self.profile, dt.date(2027, 3, 10))
        self.assertGreater(ctx.health_annual_extra(dt.date(2027, 3, 10)), 0)
        health = next(i for i in ctx.thresholds() if i["key"] == "health")
        self.assertIn("Rozliczenie roczne", health["text"])
