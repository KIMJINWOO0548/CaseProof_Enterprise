// CaseProof adaptation of the Stageshow table-edit example. See LICENSE.
import { ArrowRight, Check, CircleAlert, CircleCheck, FileText, Inbox, UserRound } from "lucide-react";
import { type Act, Button, Roll, Stage } from "stageshow";
import logo from "../../service/static/caseproof.svg";
import pack from "../../datasets/packs/fictional_harbor.json";
import "./review.css";

const rule = pack.rules.find(r => r.rule_id === "harbor-base");
if (!pack.synthetic || !rule || rule.unit !== "days" || rule.value !== 12) {
  throw new Error("Review the demo against the synthetic Harbor rule before rendering.");
}
const { clause_id: clause, rule_id: ruleName, value: ruleDays } = rule;
const days = String(ruleDays);
const actions = { evaluate: "전체 사례 평가", checking: "평가 중", pass: "현업 검토 제출", sent: "제출 완료" };
const copy = {
  fail: ["평가 실패", "답변이 조항 기준보다 2일 짧습니다."],
  edited: ["재평가 필요", "수정한 일수로 다시 평가하세요."],
  checking: ["평가 중", "전체 사례를 확인하고 있습니다."],
  pass: ["평가 통과", "답변과 조항 기준이 12일로 일치합니다."],
  sent: ["현업 검토 대기", "10일에서 12일로 수정해 평가를 통과했습니다."],
};
type Scene = {
  status: keyof typeof copy;
  value: string;
  editing: boolean;
  selected: boolean;
};
const start: Scene = { status: "fail", value: "10", editing: false, selected: false };
const poster: Scene = { ...start, value: days, status: "sent" };

async function script(a: Act<Scene>) {
  a.mark("mismatch");
  await a.wait(1700);
  await a.move("days", { duration: 720 });
  await a.wait(280);
  await a.click("days", { double: true });
  a.mark("edit");
  a.put({ editing: true, selected: true });
  await a.move({ at: "days", x: 0.1, y: 1.28 }, { duration: 430 });
  await a.wait(420);
  a.put({ selected: false, value: "", status: "edited" });
  await a.type("value", days, { interval: 200 });
  await a.wait(720);
  await a.move("action", { duration: 640 });
  await a.wait(360);
  await a.click("action");
  a.mark("evaluate");
  await a.set({ editing: false, status: "checking" });
  await a.wait(820);
  await a.set({ status: "pass" });
  a.mark("passed");
  await a.move({ at: "action", x: 1.28, y: 0.46 }, { duration: 470 });
  await a.wait(1130);
  await a.move("action", { duration: 510 });
  await a.wait(340);
  await a.click("action");
  await a.set({ status: "sent" });
  a.mark("submitted");
  await a.move({ at: "action", x: 1.28, y: 0.46 }, { duration: 460 });
  await a.wait(2900);
}

export default function Review() {
  return (
    <Stage<Scene> className="caseproof" width={960} height={504}
      compact={{ below: 760, width: 360, height: 600 }}
      initial={start} poster={poster} script={script} play="once"
      theme="dark" accent="#69e2cb" fidelity="realistic"
      cursor={{ at: { at: "clause", x: 0.78, y: 1.06 }, ripple: true, idle: 920 }}>
      {({ status, editing, selected, value }) => {
        const sent = status === "sent";
        const passed = status === "pass" || sent;
        const action = status === "fail" || status === "edited" ? "evaluate" : status;
        // The saved result changes only once the new evaluation has finished.
        const evaluated = passed ? days : start.value;
        return (
          <div className="workspace" data-state={status}>
            <div className="top">
              <img src={logo} width="24" height="24" alt="" />
              <strong>CaseProof</strong>
              <span className="environment">합성 데이터 시연</span>
              <span className="role"><UserRound size={16} />요청자</span>
            </div>
            <div className="body">
              <div className="intro">
                <div className="path"><Inbox size={16} /><span>작업함</span><span className="separator">/</span><span>Harbor</span></div>
                <div className="title">서류 제출 기한 검토</div>
              </div>
              <div className="form">
                <div className="field">
                  <span>답변 일수</span>
                  <span className="input" data-target="days" data-cursor="ibeam" data-edit={editing}>
                    <span className="digits" data-selected={selected}>{value}</span>
                    {editing && !selected && <i className="caret" />}
                    <span className="unit">일</span>
                  </span>
                </div>
                <div className="result">
                  <div className="verdict">
                    <span className="icons" data-done={passed}><CircleAlert size={20} /><CircleCheck size={20} /></span>
                    <Roll variant="fade">{copy[status][0]}</Roll>
                  </div>
                  <div className="message">
                    {Object.entries(copy).map(([key, [, message]]) =>
                      <span key={key} aria-hidden={status !== key}>{message}</span>
                    )}
                  </div>
                </div>
                <Button variant="primary" size="large" data-target="action"
                  trailingIcon={<span className="icons" data-done={sent}><ArrowRight size={18} /><Check size={18} /></span>}>
                  <span className="action-copy">{actions[action]}</span>
                </Button>
              </div>
              <div className="document">
                <div className="paper">
                  <div className="paper-title"><FileText size={20} />적용 조항 <b>{clause}</b></div>
                  <div className="clause">서류 제출 기한은 <mark data-target="clause">{days}일</mark>입니다.</div>
                  <div className="readings" data-match={passed}>
                    <div className="reading">
                      <span>평가 결과</span>
                      <div><i style={{ transform: `scaleX(${Number(evaluated) / ruleDays})` }} /></div>
                      <strong className="last-result">
                        <span aria-hidden={passed}>{start.value}일</span>
                        <span aria-hidden={!passed}>{days}일</span>
                      </strong>
                    </div>
                    <div className="reading">
                      <span>조항 기준</span>
                      <div><i /></div>
                      <strong>{days}일</strong>
                    </div>
                  </div>
                  <div className="reference">
                    <span>{ruleName} · {pack.pack_version}</span>
                    <span>2025-02-02 기준</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="steps">
              {["작성·평가", "현업 검토", "최종 검토", "데모 승인"].map((label, i) => (
                <span key={label} className={i === Number(sent) ? "current" : i === 0 ? "done" : ""}>
                  {label}
                </span>
              ))}
            </div>
          </div>
        );
      }}
    </Stage>
  );
}
