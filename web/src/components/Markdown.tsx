import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Le HTML brut n'est jamais rendu : le Markdown vient de pages tierces et du modèle.
export function Markdown({ children }: { children: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children: label, ...props }) => (
            <a {...props} target="_blank" rel="noreferrer">
              {label}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
