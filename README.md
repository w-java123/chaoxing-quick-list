# 一键查看学习通作业 / 考试

![学习通脚本图标](https://raw.githubusercontent.com/w-java123/chaoxing-quick-list/main/icon.png)

在学习通网页版集中查看各科作业和考试。支持按文件夹、科目和关键词筛选，从列表打开对应的学习通作业详情。

**[在油叉安装](https://greasyfork.org/zh-CN/scripts/614176)** · [从 GitHub 直接安装](https://raw.githubusercontent.com/w-java123/chaoxing-quick-list/main/chaoxing.user.js) · [反馈问题](https://github.com/w-java123/chaoxing-quick-list/issues)

## 安装并打开

1. 在电脑浏览器安装并启用 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/)。如果扩展提示需要允许用户脚本运行，按扩展提示完成设置。
2. 打开上方的油叉页面，点击「安装此脚本」，再在 Tampermonkey 中确认安装。两个安装入口任选一个即可。
3. 登录[学习通个人空间](https://i.chaoxing.com/base)。如果安装前已打开页面，刷新一次。
4. 页面右侧出现「查看作业」和「查看考试」两个按钮，点击即可打开列表。这两个按钮可以整体拖动，脚本会记住位置。

## 查看和筛选

- 默认显示「未完成」。要看已交、待批阅或历史作业，切换到「全部」。
- 先选文件夹，再选科目，也可以直接搜索标题或课程名。科目下拉框只显示当前筛选范围内的科目。
- 点作业旁的「立即完成」或「查看详情」，脚本会核对对应作业，再在新标签页打开学习通原页。无法确认详情时会打开该课程的作业列表，并在列表底部说明原因。
- 点「忽略」可在本机隐藏该项。要撤销，切到「已忽略」点「恢复」。脚本也会缓存已核对的详情链接，便于下次打开。
- 可以在弹窗顶部切换作业和考试。按 Esc 或点击弹窗外区域可以关闭。

## 更新和常见问题

- **怎么更新？** 在 Tampermonkey 里点「检查更新」。油叉安装的版本从油叉更新，GitHub 直装的版本从 GitHub 更新。
- **安装后没看到按钮？** 确认脚本在 Tampermonkey 中已启用，登录学习通个人空间并刷新。如果同时启用了其他作业列表脚本，可先只保留本脚本再试。
- **未完成是空的？** 切到「全部」，检查是否选中了某个文件夹、科目或搜索词。
- **列表有疑问？** 点击弹窗里的「学习通原页」核对。反馈时请写清浏览器和脚本版本，并隐去姓名、学号和带登录参数的链接。

## 数据与许可

脚本使用当前浏览器中的学习通登录状态读取列表。它不会自动答题、提交作业或开始考试。忽略记录、入口位置和详情链接缓存保存在浏览器的脚本管理器中。Vue 和 Vuetify 由 jsDelivr 提供。

本项目基于甜檸 Cirtron（lcandy2）与 Coren 的[学习通作业/考试/任务列表（优化版）](https://github.com/Cooanyh/chaoxing-list)修改，按 [AGPL-3.0-or-later](https://github.com/w-java123/chaoxing-quick-list/blob/main/LICENSE) 发布。 [源码和问题反馈](https://github.com/w-java123/chaoxing-quick-list)
