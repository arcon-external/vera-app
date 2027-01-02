package main

func (a *app) tree() *command {
	root := &command{
		name:    "vera",
		summary: "Vera quotation system: quotations, clients, drafts, and the company record.",
	}
	root.sub = concat(
		sessionCommands(),
		localCommands(),
		appCommands(),
		configCommands(),
		[]*command{
			verifyCommand(),
		},
		[]*command{
			clientsCommands(),
			quotationsCommands(),
			draftsCommands(),
			companyCommands(),
			usersCommands(),
			requestsCommands(),
			backupCommands(),
			platformCommands(),
		},
		netCommands(),
	)
	linkParents(root, nil)
	return root
}

func linkParents(c *command, parent *command) {
	c.parent = parent
	for _, child := range c.sub {
		linkParents(child, c)
	}
}

func commandGroup(name, summary string, sub ...*command) *command {
	return &command{name: name, summary: summary, sub: sub}
}

func concat(lists ...[]*command) []*command {
	var out []*command
	for _, list := range lists {
		out = append(out, list...)
	}
	return out
}
