import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Minus, Plus } from "lucide-react";

interface CollapsibleCardProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

export const CollapsibleCard = ({ title, subtitle, children, defaultOpen = true, className = "" }: CollapsibleCardProps) => {
  const [open, setOpen] = useState(defaultOpen);
  
  return (
    <Card className={`shadow-soft border-border overflow-hidden ${className}`}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full px-5 py-4 flex items-center justify-between hover:bg-secondary/30 transition-colors"
      >
        <div>
          <h3 className="font-display font-bold text-sm">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        <div className="w-7 h-7 rounded-full bg-secondary flex items-center justify-center">
          {open ? <Minus className="w-3.5 h-3.5 text-muted-foreground" /> : <Plus className="w-3.5 h-3.5 text-muted-foreground" />}
        </div>
      </button>
      <div className={`transition-all duration-300 ease-in-out ${open ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"} overflow-hidden`}>
        <div className="px-5 pb-5">
          {children}
        </div>
      </div>
    </Card>
  );
};
