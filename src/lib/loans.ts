import { supabase } from "./supabase";

export type Loan = {
  id: string;
  user_id: string;
  name: string;
  creditor: string | null;
  total_amount: number;
  interest_rate: number;
  installments: number;
  paid_installments: number;
  start_date: string | null;
  end_date: string | null;
  installment_values: number[] | null;
  current_balance: number;
  created_at: string;
  updated_at: string;
};

export type LoanPayment = {
  id: string;
  user_id: string;
  loan_id: string;
  installment_number: number;
  nominal_amount: number;
  paid_amount: number;
  discount: number;
  payment_date: string;
  description: string | null;
  created_at: string;
};

export async function getLoans(): Promise<Loan[]> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase
    .from("loans")
    .select("*")
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data || []) as Loan[];
}

export async function getLoanPayments(loanId: string): Promise<LoanPayment[]> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase
    .from("loan_payments")
    .select("*")
    .eq("loan_id", loanId)
    .eq("user_id", userData.user.id)
    .order("payment_date", { ascending: true });

  if (error) throw error;
  return (data || []) as LoanPayment[];
}

export async function createLoan(loan: Omit<Loan, "id" | "created_at" | "updated_at" | "paid_installments" | "current_balance">): Promise<Loan> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error("Usuário não autenticado.");

  const { data, error } = await supabase
    .from("loans")
    .insert({
      ...loan,
      user_id: userData.user.id,
      paid_installments: 0,
      current_balance: loan.total_amount,
    })
    .select()
    .single();

  if (error) throw error;
  return data as Loan;
}

export async function updateLoan(id: string, updates: Partial<Loan>): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error("Usuário não autenticado.");

  const { error } = await supabase
    .from("loans")
    .update(updates)
    .eq("id", id)
    .eq("user_id", userData.user.id);

  if (error) throw error;
}

export async function deleteLoan(id: string): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error("Usuário não autenticado.");

  const { error } = await supabase
    .from("loans")
    .delete()
    .eq("id", id)
    .eq("user_id", userData.user.id);

  if (error) throw error;
}

export async function payLoanInstallment(
  loanId: string,
  installmentNumber: number,
  nominalAmount: number,
  paidAmount: number,
  paymentDate: string,
  description?: string
): Promise<LoanPayment> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error("Usuário não autenticado.");

  const discount = Math.max(0, nominalAmount - paidAmount);

  const { data, error } = await supabase
    .from("loan_payments")
    .insert({
      user_id: userData.user.id,
      loan_id: loanId,
      installment_number: installmentNumber,
      nominal_amount: nominalAmount,
      paid_amount: paidAmount,
      discount,
      payment_date: paymentDate,
      description: description || `Parcela ${installmentNumber}`,
    })
    .select()
    .single();

  if (error) throw error;
  return data as LoanPayment;
}

export async function deleteLoanPayment(id: string): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error("Usuário não autenticado.");

  const { error } = await supabase
    .from("loan_payments")
    .delete()
    .eq("id", id)
    .eq("user_id", userData.user.id);

  if (error) throw error;
}

export function calculatePRICE(principal: number, monthlyRate: number, installments: number): number[] {
  if (
    !Number.isFinite(principal) ||
    principal < 0 ||
    !Number.isFinite(monthlyRate) ||
    monthlyRate < 0 ||
    !Number.isInteger(installments) ||
    installments <= 0
  ) {
    return [];
  }

  if (principal === 0) {
    return Array.from({ length: installments }, () => 0);
  }

  const factor = Math.pow(1 + monthlyRate, installments);
  const payment = monthlyRate === 0
    ? principal / installments
    : principal * (monthlyRate * factor) / (factor - 1);

  const values: number[] = [];
  let balance = principal;

  for (let i = 0; i < installments; i++) {
    const interest = balance * monthlyRate;
    // Use rounded payments in the balance calculation so the final installment
    // settles the actual remaining balance, including its accrued interest.
    const installment = i === installments - 1
      ? balance + interest
      : payment;
    const roundedInstallment = Number(installment.toFixed(2));

    values.push(roundedInstallment);
    balance = Math.max(0, balance - (roundedInstallment - interest));
  }

  return values;
}

export function getLoanInstallmentValue(loan: Loan, installmentNumber: number): number | null {
  if (!loan.total_amount || !loan.installments || installmentNumber < 1 || installmentNumber > loan.installments) return null;
  
  // Se tem valores customizados, usa o valor da segunda parcela como padrão
  if (loan.installment_values && loan.installment_values.length >= 2) {
    return Number(loan.installment_values[1]);
  }
  
  if (loan.interest_rate) {
    let monthlyRate = loan.interest_rate / 100;
    if (monthlyRate > 0.10) {
      monthlyRate = Math.pow(1 + monthlyRate, 1/12) - 1;
    }
    const values = calculatePRICE(loan.total_amount, monthlyRate, loan.installments);
    const nominal = values[installmentNumber - 1] || null;
    if (nominal && nominal > loan.total_amount) {
      return Number((loan.total_amount / loan.installments).toFixed(2));
    }
    return nominal;
  }
  
  return Number((loan.total_amount / loan.installments).toFixed(2));
}

export function getTotalPaid(loan: Loan): number {
  return loan.total_amount - loan.current_balance;
}

export function getTotalDiscount(payments: LoanPayment[]): number {
  return payments.reduce((sum, p) => sum + p.discount, 0);
}
