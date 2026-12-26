import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';
import { containsUrdu } from '../utils/textUtils.ts';

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode };
    return extractText(props.children);
  }
  return '';
}

const CodeBlock: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const [copied, setCopied] = useState(false);

  const codeElement = React.Children.toArray(children).find((child) => React.isValidElement(child));
  const className =
    React.isValidElement(codeElement) && (codeElement.props as { className?: string }).className
      ? String((codeElement.props as { className?: string }).className)
      : '';
  const langMatch = className.match(/language-([\w+-]+)/);
  const language = langMatch ? langMatch[1] : 'code';
  const rawCode = extractText(children).replace(/\n$/, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <div
      dir="ltr"
      className="my-3 overflow-hidden rounded-lg border border-[#080925]/12 bg-[#F8F8FA] dark:border-white/12 dark:bg-[#10132C]"
    >
      <div className="flex items-center justify-between border-b border-[#080925]/10 px-3.5 py-2 text-xs text-[#282828] dark:border-white/10 dark:text-white/75">
        <span className="font-mono lowercase">{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[#080925] hover:bg-[#080925]/8 dark:text-white dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono">
        {children}
      </pre>
    </div>
  );
};

export const MarkdownRenderer: React.FC<{ content: string; className?: string }> = ({
  content,
  className = '',
}) => {
  const isUrdu = containsUrdu(content);
  return (
    <div
      dir={isUrdu ? 'rtl' : 'ltr'}
      lang={isUrdu ? 'ur' : 'en'}
      className={`pb-prose text-[15px] ${isUrdu ? 'font-urdu text-right' : ''} ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          a: ({ href, children }) => {
            const safe =
              href && (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('mailto:'))
                ? href
                : undefined;
            return (
              <a href={safe} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
